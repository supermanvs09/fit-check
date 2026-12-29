"use client";
import { ArrowSquareOutIcon, CalendarBlankIcon, CheckCircleIcon, FileCodeIcon, FingerprintIcon, FunnelIcon, GitBranchIcon, GitCommitIcon, KeyIcon, LightningIcon, ProhibitIcon, QuestionIcon, SealCheckIcon, WarningDiamondIcon } from "@phosphor-icons/react";
import { Check, OctagonAlert, ShieldCheck, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { ago, dateTime, human, int, plural } from "@/lib/format";
import { HOST, useGet, useNames, useParam, useScope } from "@/lib/hooks";
import type { Leak, LeakCounts, LeakFull, PageOf, Repo } from "@/lib/types";
import { PlatformTile } from "./brand";
import { Said, Steps } from "./finding";
import { Severity, SEVS, Status, usePerson } from "./labels";
import { Decide, type Do } from "./leak";
import { FilterBar, ListTable, PickBar, useList, usePicked } from "./lists";
import { Choices } from "./stats";
import { Avatar, Badge, Button, Dialog, LinkButton, Load, Note, Rows, Tip, type Row } from "./ui";

const WORKS: Record<Leak["verification"], [label: string, tone: "bad" | "good" | "neutral", about: string]> = {
  live: ["Still works", "bad", "The service it belongs to accepted it"], dead: ["No longer works", "good", "The service it belongs to refused it"], unknown: ["Not known", "neutral", "It was tried, without a clear answer"], unchecked: ["Not tried", "neutral", "There is no safe way to try this kind"],
};
export const Works = ({ value }: { value: Leak["verification"] }) => <Tip text={WORKS[value]?.[2]}><Badge tone={WORKS[value]?.[1] ?? "neutral"}>{WORKS[value]?.[0] ?? human(value)}</Badge></Tip>;
/** Why the scanner put it on the list where it is. */
const LANE: Record<Leak["lane"], [label: string, about: string]> = {
  likely: ["Sure", "It has the exact form of a real secret."], unsure: ["Unsure", "It could be a secret. Somebody who knows the code sees it at once."], repeated: ["Repeated", "The same line stands in three or more files, as in templates and copies."],
  noise: ["Looks like an example", "It has the form of an example, a checksum or a plain address."], unlikely: ["Unlikely", "It stands where secrets rarely are, or is too simple to be one."], hidden: ["Hidden", "Somebody chose not to see it again."],
};
const NEXT: Record<string, string> = { page_on_call: "Call whoever is on duty", trigger_remediation: "Replace it at once", notify_soc: "Tell the security team", log_only: "No hurry" };
const line = (r: { file_path: string; line_number: number | null }) => `${r.file_path}${r.line_number ? `:${r.line_number}` : ""}`;
/** The choice of platforms in the header cannot narrow this list: a string in the code does not always say what it opens. */
export function About({ children }: { children: string }) {
  return <>{children}{useScope().all ? "" : " Secrets of every platform are listed, whatever is chosen above."}</>;
}
/** A link that came with the data is only opened when it is a web address. */
const web = (u: string | null) => (u && /^https:\/\/[^\s]+$/i.test(u) ? u : null);

/** The line of code as it stands in the file, with the secret covered. */
function Code({ r }: { r: LeakFull }) {
  const url = web(r.url), text = r.line_preview ?? r.redacted;
  return (
    <figure className="overflow-hidden rounded-lg border">
      <figcaption className="flex items-center gap-2.5 border-b bg-soft py-2 pl-3.5 pr-2"><FileCodeIcon aria-hidden className="size-[18px] shrink-0 text-ink-2" /><span className="min-w-0 flex-1 truncate text-sm font-medium" title={r.file_path}><bdi>{r.file_path}</bdi></span>{url && <a href={url} target="_blank" rel="noreferrer noopener" className="btn flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-sm font-medium text-brand-ink hover:bg-sunken">Open in {HOST[r.code_host]?.replace("AWS ", "") ?? "the code"}<ArrowSquareOutIcon aria-hidden /></a>}</figcaption>
      <div className="flex font-mono text-[13px] leading-6"><span aria-label={r.line_number ? `Line ${r.line_number}` : undefined} className="num shrink-0 select-none border-r bg-bad-soft px-3.5 py-3 text-right text-bad-ink">{r.line_number ?? "–"}</span><code tabIndex={0} className="min-w-0 flex-1 overflow-x-auto whitespace-pre bg-bad-soft/45 px-4 py-3">{text}</code></div>
    </figure>
  );
}
/** Who put it there, as the commit says. */
function Commit({ r }: { r: LeakFull }) {
  const name = r.author ?? r.committer_email ?? "Not known", change = r.additions !== null || r.deletions !== null;
  return (
    <div className="mt-3 flex gap-3.5 rounded-lg border px-4 py-3.5"><Avatar name={name} className="size-9" /><div className="min-w-0 flex-1">
      <p className="wrap-anywhere">{r.commit_message ? <span className="font-medium">{r.commit_message.split("\n")[0]}</span> : <span className="text-ink-2">Without a message</span>}</p>
      <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-sm text-ink-2"><Tip text="As written in the commit. Anybody can write any name there."><span>{name}</span></Tip>{r.committed_at && <span>{dateTime(r.committed_at)}</span>}{r.commit_hash && <code className="text-xs">{r.commit_hash.slice(0, 10)}</code>}{r.files_changed ? <span>{plural(r.files_changed, "file")}</span> : null}{change && <span className="num"><span className="text-good-ink">+{int(r.additions ?? 0)}</span> <span className="text-bad-ink">−{int(r.deletions ?? 0)}</span></span>}</p>
    </div></div>
  );
}
/** What somebody with this secret could open. */
function Opens({ r }: { r: LeakFull }) {
  const n = useNames(), [all, setAll] = useState(false), c = r.credential, reach = [...r.reach].sort((a, b) => Number(b.relation === "holds_role") - Number(a.relation === "holds_role"));
  return (
    <section className="mt-8"><h3 className="text-md">What it opens</h3>
      {!c ? <p className="mt-1.5 text-ink-2">It does not match any credential of your connected platforms, so this is not known. {r.verification === "live" && "It still works, so find out where it came from first."}</p> : (
        <>
          <p className="mt-1.5 text-ink-2">{c.gone ? "The credential was deleted. It opens nothing any more." : c.holder_id ? <>It signs in as <Link href={`/records/${c.holder_id}`} className="font-medium text-ink hover:underline">{c.holder_name}</Link>{c.holder_privileged ? ", an administrator" : ""}.{!reach.length && " Nothing it can reach was read."}</> : "Nobody uses it as far as we know."}</p>
          {reach.length > 0 && <ul className="mt-3 overflow-hidden rounded-lg border">{reach.slice(0, all ? undefined : 5).map((x) => <li key={x.relation + x.id} className="cell flex items-center gap-3 border-b px-4 py-2.5 last:border-b-0"><PlatformTile name={x.platform} type={x.native_type} className="size-8" /><span className="min-w-0 flex-1"><Link href={`/records/${x.id}`} className="block truncate font-medium hover:underline">{x.name}</Link><span className="block truncate text-sm text-ink-2">{n.type(x.native_type)}</span></span>{x.attributes?.writes === true ? <Badge tone="wait">Read and change</Badge> : <span className="text-sm text-ink-2">{x.relation === "holds_role" ? "Has this role" : x.relation === "reads_secret" ? "Reads it" : "Read"}</span>}</li>)}
            {!all && reach.length > 5 && <li><button type="button" onClick={() => setAll(true)} className="item w-full px-4 py-2.5 text-left font-medium text-brand-ink hover:bg-sunken">Show {reach.length - 5} more</button></li>}</ul>}
        </>)}
    </section>
  );
}
export function LeakDrawer({ id, row, onClose, ask }: { id: string; row?: Leak; onClose: () => void; ask: (a: Do) => void }) {
  const q = useGet<LeakFull>(`/exposure/${id}`), d = q.data, r = d ?? row, c = r?.credential, person = usePerson(), past = r && (r.detection_status !== "active" || r.decision === "false_alarm" || r.decision === "accepted" || r.lane === "hidden");
  return (
    <Dialog open side onClose={onClose} face={r && <PlatformTile name={c?.platform ?? r.code_host} type={c?.type} className="size-12" />} title={r?.secret_type ?? "Secret"} about={r && `${HOST[r.code_host] ?? human(r.code_host)}, ${r.repository_path}`}
      footer={r && (past ? <Button onClick={() => ask("undecided")}>Back to review</Button> : <><Button onClick={() => ask("false_alarm")}>Not a secret</Button><Button onClick={() => ask("accepted")}>Accept the risk</Button>{r.decision !== "real" && <Button onClick={() => ask("real")}>It is real</Button>}<Button look="primary" onClick={() => ask("fixed")}><Check />It is replaced</Button></>)}>
      <Load q={q}>{(d) => (
        <>
          <p className="mb-4 flex flex-wrap items-center gap-2.5"><Severity value={d.severity} /><Works value={d.verification} />{d.in_history && <Badge>Only in the history</Badge>}{d.lane !== "likely" && <Badge tone="wait">{LANE[d.lane][0]}</Badge>}</p>
          <Code r={d} /><Commit r={d} />
          {d.in_history && <p className="mt-3 text-ink-2">The file no longer has it, but everybody with a copy of the repository can still read it.</p>}
          <Opens r={d} />
          <Rows className="mt-8 gap-y-5 sm:grid-cols-[11rem_1fr]" items={[
            ...(d.decision ? [["Decided", <span key="d"><Status value={d.decision} /> <span className="text-ink-2">{d.decided_by ? `by ${person(d.decided_by)}, ` : ""}{ago(d.decided_at)}</span></span>, SealCheckIcon] as Row] : []),
            ["How sure", <span key="s">{LANE[d.lane][0]}<span className="block text-sm text-ink-2">{LANE[d.lane][1]}</span></span>, QuestionIcon], ...(d.recommended_action && NEXT[d.recommended_action] ? [["Scanner advises", NEXT[d.recommended_action], LightningIcon] as Row] : []),
            ["Credential", c ? <span key="c" className="flex flex-wrap items-center gap-x-2.5 gap-y-1"><Link href={`/records/${c.id}`} className="break-all font-medium hover:underline">{c.name}</Link>{!c.sure && <span className="basis-full text-sm text-ink-2">Matched by its name or number. Make sure it is the same one.</span>}</span> : "Not found in your platforms", FingerprintIcon],
            ["Branch", d.branch, GitBranchIcon], ["Commit", d.commit_hash && <code key="h" className="break-all text-sm">{d.commit_hash}</code>, GitCommitIcon], ["Repository", <Link key="r" href={`/exposure/repositories?q=${encodeURIComponent(d.repository_path)}`} className="break-all hover:underline">{d.repository_path}{d.repo_visibility === "public" && <Badge tone="bad" className="ml-2">Public</Badge>}</Link>, FileCodeIcon], ["Found", `${dateTime(d.detected_at)}, by ${human(d.scanner_name)}`, CalendarBlankIcon],
          ]} />
          {d.decision_note && <Said>{d.decision_note}</Said>}
          {d.other_places.length > 0 && <section className="mt-8"><h3 className="text-md">The same secret in {plural(d.other_places.length, "other place")}</h3><ul className="mt-3 overflow-hidden rounded-lg border">{d.other_places.slice(0, 12).map((x) => <li key={x.id} className="border-b px-4 py-2.5 last:border-b-0"><p className="break-all font-mono text-[13px]">{line(x)}</p><p className="text-sm text-ink-2">{x.repository_path}, found {ago(x.detected_at)}</p></li>)}</ul></section>}
          <h3 className="mb-4 mt-8 text-md">What to do</h3>
          <Steps steps={d.steps.length ? d.steps : [{ title: "Make a new secret", detail: c ? `On ${c.holder_name ?? c.name}, and give it to what uses it.` : "Where this one came from, and give it to what uses it." }, { title: "Revoke the old one", detail: "This is the step that counts. Until then anybody who has the code can use it." }, { title: "Keep it out of the code", detail: "Read it from a secret store when the program starts." }, { title: "Look for signs of misuse", detail: c?.holder_id ? "Check what the identity did since the day it was found." : "Check the logs of the service it belongs to." }]} />
          {c?.holder_id && <LinkButton size="sm" className="mt-5" href={`/activity?identity=${c.holder_id}&window=30d`}>See what it did</LinkButton>}
        </>)}</Load>
    </Dialog>
  );
}

/** From the place it was found to what it opens: why this one comes first. */
function First({ open }: { open: (id: string) => void }) {
  const q = useGet<PageOf<Leak>>("/exposure", { view: "review", verification: "live", page_size: 1 }), r = q.data?.data[0], c = r?.credential;
  if (!r) return null;
  const Step = (k: string, face: React.ReactNode, title: React.ReactNode, text: React.ReactNode, last?: boolean) => <li key={k} className="relative flex min-w-0 items-center gap-3.5 bg-surface p-5"><span className="shrink-0">{face}</span><span className="min-w-0 flex-1"><span className="block text-sm text-ink-2">{k}</span><span className="block truncate font-medium">{title}</span><span className="block truncate text-sm text-ink-2">{text}</span></span>{!last && <span aria-hidden className="absolute -right-3 top-1/2 z-10 grid size-6 -translate-y-1/2 place-items-center rounded-full border bg-surface text-ink-2 max-lg:hidden">→</span>}</li>;
  return (
    <section aria-label="Replace this first" className="panel mb-5 overflow-hidden rounded-lg border bg-surface">
      <div className="flex flex-wrap items-center gap-3 border-b px-5 py-3.5"><span className="grid size-9 shrink-0 place-items-center rounded-md bg-bad-soft text-bad-ink"><OctagonAlert className="size-[18px]" /></span><div className="min-w-0 flex-1 basis-56"><h2 className="text-md">Replace this first</h2><p className="text-sm text-ink-2">It still works, so anybody who can read the code can use it.</p></div>{c?.holder_id && <LinkButton look="quiet" href={`/activity?identity=${c.holder_id}&window=30d`}>See what it did</LinkButton>}<Button look="primary" onClick={() => open(r.id)}>How to replace it</Button></div>
      <ol className="grid gap-px bg-line lg:grid-cols-3">
        {Step("Found in", <PlatformTile name={r.code_host} className="size-11" />, r.repository_path, line(r))}
        {Step("The secret", <span className="grid size-11 place-items-center rounded-[10px] bg-sunken text-ink-2"><KeyIcon className="size-5" /></span>, r.secret_type, <>{r.redacted}, found {ago(r.detected_at)}</>)}
        {Step("Signs in as", c?.holder_id ? <PlatformTile name={c.platform} className="size-11" /> : <span className="grid size-11 place-items-center rounded-[10px] bg-sunken text-ink-2"><FingerprintIcon className="size-5" /></span>, c?.holder_id ? <Link href={`/records/${c.holder_id}`} className="hover:underline">{c.holder_name}</Link> : "Not known", c?.holder_privileged ? <span className="text-bad-ink">Administrator, can do everything</span> : c?.holder_id ? "Open it to see what it can reach" : "It does not match anything that was read", true)}
      </ol>
    </section>
  );
}

const ICON = { review: WarningDiamondIcon, confirmed: KeyIcon, fixed: CheckCircleIcon, dismissed: ProhibitIcon, filtered: FunnelIcon };
/** The list of secrets: of the code as it is now, or of what older versions of it had. */
export function Leaks({ old }: { old?: boolean }) {
  const base = old ? "/exposure/history" : "/exposure", repos = useGet<PageOf<Repo>>("/repositories", { page_size: 100 }), [view] = useParam("view", "review"), filtered = view === "filtered";
  const list = useList<Leak, LeakCounts>("/exposure", { fixed: { view: "review", ...(old && { history: true }) }, tally: (c) => ({ ...(view === "review" && { lane: { unsure: c.unsure, likely: c.review - c.unsure } }) }), fields: [
    { key: "view", label: "Show", options: [] }, { many: true, key: "works", param: "verification", label: "Does it work", options: [["live", "Yes"], ["dead", "No"], ["unknown", "Not known"], ["unchecked", "Not tried"]] }, ...(old ? [] : [{ many: true, key: "lane", label: filtered ? "Why" : "How sure", options: (filtered ? ["repeated", "noise", "unlikely"] : ["likely", "unsure"]).map((k): [string, string] => [k, LANE[k as Leak["lane"]][0]]) }]),
    { many: true, key: "severity", label: "Severity", options: SEVS.map((s): [string, string] => [s, human(s)]) }, { many: true, key: "repository", label: "Repository", options: (repos.data?.data ?? []).map((r): [string, string] => [r.path, r.path]) }, { many: true, key: "host", param: "code_host", label: "Code on", options: Object.entries(HOST) }] }), c = list.counts;
  const [picked, setPicked] = usePicked(list.key), [open, setOpen] = useParam("open"), [ask, setAsk] = useState<{ ids: string[]; action: Do } | null>(null), can = picked.length ? list.rows.filter((r) => picked.includes(r.id)) : [];
  const to = (v: string) => (v === "review" ? base : `${base}?view=${v}`), go = (key: keyof typeof ICON, label: string, note: string) => ({ key, label, note, value: c?.[key] ?? "–", icon: ICON[key], href: to(key) });
  return (
    <>
      <Choices label="Exposed secrets" on={view} items={[{ ...go("review", "To decide", c ? (c.unsure && !old ? `${c.unsure} the scanner is unsure of` : c.repositories ? `In ${plural(c.repositories, "repository", "repositories")}` : "Nothing waits") : ""), hot: Boolean(c?.live) }, go("confirmed", "Confirmed", "Real, not replaced yet"), go("fixed", "Fixed", "Replaced and revoked"), go("dismissed", "Put aside", "Not a secret, or accepted"), ...(old ? [] : [go("filtered", "Filtered out", "Probably not secrets")])]} />
      {!old && view === "review" && !list.filtered && Boolean(c?.live) && <First open={setOpen} />}
      {filtered && <Note className="mb-4">The scanner put these aside by itself. A real secret can end up here, so look through them now and then.</Note>}
      <FilterBar list={list} placeholder="Repository, file, person or type" />
      <ListTable<Leak> list={list} id={(r) => r.id} name={(r) => r.secret_type} label="Exposed secrets" picked={picked} onPick={setPicked} head={["Secret", "Severity", { label: filtered ? "Why it is here" : "Works" }, "Where", { label: "Belongs to", cut: 2 }, { label: "Added by", cut: 1 }, "Found"]} empty={{ title: view === "review" ? "Nothing to decide" : "None", text: view === "review" ? (old ? "Nothing was found in older versions of the code. Repositories shows which ones were searched." : "Every secret that was found has been decided on.") : "Nothing here yet.", icon: ShieldCheck }}
        row={(r) => (
          <>
            <td><div className="flex items-center gap-3"><PlatformTile name={r.credential?.platform ?? r.code_host} type={r.credential?.type} tip /><div className="min-w-0"><button type="button" onClick={() => setOpen(r.id)} className="block max-w-60 truncate text-left font-medium hover:underline">{r.secret_type}</button><p className="max-w-60 truncate text-sm text-ink-2"><code className="text-[13px]">{r.redacted}</code>{r.places > 1 && `, in ${r.places} places`}</p></div></div></td>
            <td><Severity value={r.severity} /></td><td>{filtered ? <Tip text={LANE[r.lane][1]}><span>{LANE[r.lane][0]}</span></Tip> : <span className="flex flex-wrap items-center gap-1.5"><Works value={r.verification} />{r.lane === "unsure" && view === "review" && <Tip text={LANE.unsure[1]}><Badge tone="wait">Unsure</Badge></Tip>}</span>}</td>
            <td><p className="max-w-64 truncate" title={r.file_path}>{line(r)}</p><p className="max-w-64 truncate text-sm text-ink-2">{r.repository_path}</p></td><td>{r.credential ? <Link href={`/records/${r.credential.holder_id ?? r.credential.id}`} className="block max-w-40 truncate hover:underline">{r.credential.holder_name ?? r.credential.name}</Link> : <span className="whitespace-nowrap text-ink-3">Not known</span>}</td><td><span className="block max-w-36 truncate text-ink-2">{r.author ?? r.committer_email ?? "–"}</span></td><td className="whitespace-nowrap text-ink-2">{ago(r.detected_at)}</td>
          </>)} />
      <PickBar n={picked.length} clear={() => setPicked([])} label="With the chosen secrets">{view === "fixed" || view === "dismissed" ? <Button size="sm" look="primary" onClick={() => setAsk({ ids: picked, action: "undecided" })}>Back to review</Button> : <>{view !== "confirmed" && <Button size="sm" look={filtered ? "quiet" : "primary"} onClick={() => setAsk({ ids: picked, action: "real" })}><OctagonAlert />Real</Button>}{!filtered && <Button size="sm" look={view === "confirmed" ? "primary" : "quiet"} onClick={() => setAsk({ ids: picked, action: "fixed" })}><Check />Replaced</Button>}<Button size="sm" look={filtered ? "primary" : "quiet"} onClick={() => setAsk({ ids: picked, action: "false_alarm" })}><X />Not a secret</Button></>}</PickBar>
      {open && !ask && <LeakDrawer id={open} row={list.rows.find((r) => r.id === open)} onClose={() => setOpen("")} ask={(action) => setAsk({ ids: [open], action })} />}
      {ask && <Decide {...ask} hide={Boolean((list.q.data as { scanner?: boolean } | undefined)?.scanner)} files={can.length ? new Set(can.map((r) => r.repository_path + r.file_path)).size : 1} onClose={(done) => { setAsk(null); if (done) { setOpen(""); setPicked([]); } }} />}
    </>
  );
}
