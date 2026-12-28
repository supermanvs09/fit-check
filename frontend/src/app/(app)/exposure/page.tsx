"use client";
import { Closed, Decide, type Do } from "@/components/leak";
import { CalendarBlankIcon, CheckCircleIcon, CodeIcon, FileCodeIcon, FingerprintIcon, GitBranchIcon, GitCommitIcon, IdentificationBadgeIcon, KeyIcon, PulseIcon, SirenIcon, SpinnerIcon, UserIcon, WarningDiamondIcon, WarningIcon } from "@phosphor-icons/react";
import { Check, FolderGit2, OctagonAlert, ShieldCheck, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { ago, dateTime, human, plural } from "@/lib/format";
import { HOST, useCan, useGet } from "@/lib/hooks";
import type { Leak, PageOf } from "@/lib/types";
import { PlatformTile } from "@/components/brand";
import { Said, Steps } from "@/components/finding";
import { Severity, Status, usePerson, Who } from "@/components/labels";
import { FilterBar, ListTable, PickBar, useList, usePicked } from "@/components/lists";
import { StatRow } from "@/components/stats";
import { Badge, Button, Dialog, LinkButton, Page, Rows, type Row } from "@/components/ui";

type Counts = { review: number; confirmed: number; fixed: number; dismissed: number; live: number };
const WORKS: Record<string, [string, "bad" | "good" | "neutral"]> = { live: ["Still works", "bad"], dead: ["No longer works", "good"], unknown: ["Not known if it works", "neutral"] };
const Works = ({ value }: { value: string }) => <Badge tone={WORKS[value]?.[1] ?? "neutral"}>{WORKS[value]?.[0] ?? human(value)}</Badge>;

export default function Exposure() {
  if (!useCan()("exposure")) return <Closed />;
  return <Page wide title="Credential exposure" about="Keys, tokens and passwords that a scanner found in source code. Only a short piece of each is kept, never the secret." actions={<LinkButton href="/exposure/repositories"><FolderGit2 />Repositories</LinkButton>}><Leaks /></Page>;
}
/** From the place it was found to what it opens: why this one comes first. */
function First({ open }: { open: (r: Leak) => void }) {
  const q = useGet<PageOf<Leak>>("/exposure", { view: "review", verification: "live", page_size: 1 }), r = q.data?.data[0], c = r?.credential;
  if (!r) return null;
  const Step = (k: string, face: React.ReactNode, title: React.ReactNode, line: React.ReactNode, end?: React.ReactNode) => <li key={k} className="relative flex min-w-0 items-center gap-3.5 bg-surface p-5"><span className="shrink-0">{face}</span><span className="min-w-0 flex-1"><span className="block text-sm text-ink-2">{k}</span><span className="block truncate font-medium">{title}</span><span className="block truncate text-sm text-ink-2">{line}</span>{end}</span></li>;
  return (
    <section aria-label="Replace this first" className="mb-6 overflow-hidden rounded-lg border bg-surface">
      <div className="flex flex-wrap items-center gap-3 border-b px-5 py-3.5"><span className="grid size-9 shrink-0 place-items-center rounded-md bg-bad-soft text-bad-ink"><OctagonAlert className="size-[18px]" /></span><div className="min-w-0 flex-1 basis-56"><h2 className="text-md">Replace this first</h2><p className="text-sm text-ink-2">It still works, so anybody who can read the code can use it.</p></div>{c?.holder_id && <LinkButton look="quiet" href={`/activity?identity=${c.holder_id}&window=30d`}>See what it did</LinkButton>}<Button look="primary" onClick={() => open(r)}>How to replace it</Button></div>
      <ol className="grid gap-px bg-line lg:grid-cols-3">
        {Step("Found in", <PlatformTile name={r.code_host} className="size-11" />, r.repository_path, `${r.file_path}${r.line_number ? `, line ${r.line_number}` : ""}`)}
        {Step("The secret", <PlatformTile name={c?.platform ?? r.code_host} type={c?.type} className="size-11" />, r.secret_type, <>{r.redacted}, found {ago(r.detected_at)}</>)}
        {Step("Signs in as", c?.holder_id ? <PlatformTile name={c.platform} className="size-11" /> : <span className="grid size-11 place-items-center rounded-[10px] bg-sunken text-ink-2"><FingerprintIcon className="size-5" /></span>, c?.holder_id ? <Link href={`/records/${c.holder_id}`} className="hover:underline">{c.holder_name}</Link> : "Not known", c?.holder_privileged ? <span className="text-bad-ink">Administrator, can do everything</span> : c?.holder_id ? "Open it to see what it can reach" : "It does not match anything that was read")}
      </ol>
    </section>
  );
}
function Leaks() {
  const list = useList<Leak, Counts>("/exposure", { fixed: { view: "review" }, tally: (c) => ({ view: { "": c.review, confirmed: c.confirmed, fixed: c.fixed, dismissed: c.dismissed } }), fields: [{ key: "view", label: "Status", first: "To look at", options: [["confirmed", "Real"], ["fixed", "Fixed"], ["dismissed", "Put aside"]] }, { many: true, key: "works", param: "verification", label: "Does it work", options: [["live", "Yes"], ["dead", "No"], ["unknown", "Not known"]] }, { key: "history", label: "Where", options: [["0", "In the code now"], ["1", "Only in the history"]], send: (v) => ({ in_history: v === "1" }) }, { many: true, key: "host", param: "code_host", label: "Code on", options: Object.entries(HOST) }] }), c = list.counts, tab = list.params.get("view") || "review";
  const [picked, setPicked] = usePicked(list.key), [open, setOpen] = useState<Leak | null>(null), [ask, setAsk] = useState<{ ids: string[]; action: Do } | null>(null);
  return (
    <>
      <StatRow label="Exposed secrets in numbers" items={[{ key: "r", label: "To look at", value: c?.review ?? "–", icon: WarningDiamondIcon, note: "Nobody has decided yet", href: "/exposure" }, { key: "l", label: "Still work", value: c?.live ?? "–", icon: SirenIcon, note: "Anybody with the code can use them", href: "/exposure?works=live" }, { key: "c", label: "Confirmed as real", value: c?.confirmed ?? "–", icon: KeyIcon, note: "Waiting to be replaced", href: "/exposure?view=confirmed" }, { key: "f", label: "Fixed", value: c?.fixed ?? "–", icon: CheckCircleIcon, note: "Replaced and revoked", href: "/exposure?view=fixed" }]} />
      {tab === "review" && !list.filtered && Boolean(c?.live) && <First open={setOpen} />}
      <FilterBar list={list} placeholder="Repository, file or type" />
      <ListTable<Leak> list={list} id={(r) => r.id} name={(r) => r.secret_type} label="Exposed secrets" picked={picked} onPick={setPicked} head={["Secret", "Severity", "Works", "Where", { label: "Belongs to", cut: 2 }, { label: "Found", cut: 1 }]} empty={{ title: tab === "review" ? "Nothing to look at" : "None", text: tab === "review" ? "Every secret that was found has been decided on." : "Nothing here yet.", icon: ShieldCheck }}
        row={(r) => (
          <>
            <td><div className="flex items-center gap-3"><PlatformTile name={r.credential?.platform ?? r.code_host} type={r.credential?.type} tip /><div className="min-w-0"><button type="button" onClick={() => setOpen(r)} className="block max-w-64 truncate text-left font-medium hover:underline">{r.secret_type}</button><p className="truncate text-sm text-ink-2">{r.redacted}{r.places > 1 && `, in ${r.places} places`}</p></div></div></td>
            <td><Severity value={r.severity} /></td><td><Works value={r.verification} /></td><td><p className="max-w-64 truncate" title={r.file_path}>{r.file_path}{r.line_number && `:${r.line_number}`}</p><p className="max-w-64 truncate text-sm text-ink-2">{r.repository_path}{r.in_history && ", only in the history"}</p></td>
            <td>{r.credential ? <Link href={`/records/${r.credential.holder_id ?? r.credential.id}`} className="block max-w-44 truncate hover:underline">{r.credential.holder_name ?? r.credential.name}</Link> : <span className="text-ink-3">Not known</span>}</td><td className="whitespace-nowrap text-ink-2">{ago(r.detected_at)}</td>
          </>)} />
      <PickBar n={picked.length} clear={() => setPicked([])} label="With the chosen secrets">{tab === "review" || tab === "confirmed" ? <>{tab === "review" && <Button size="sm" look="primary" onClick={() => setAsk({ ids: picked, action: "real" })}><OctagonAlert />Real</Button>}<Button size="sm" look={tab === "confirmed" ? "primary" : "quiet"} onClick={() => setAsk({ ids: picked, action: "fixed" })}><Check />Fixed</Button><Button size="sm" look="quiet" onClick={() => setAsk({ ids: picked, action: "false_alarm" })}><X />False alarm</Button></> : <Button size="sm" look="primary" onClick={() => setAsk({ ids: picked, action: "undecided" })}>Back to review</Button>}</PickBar>
      {open && !ask && <LeakDrawer r={open} onClose={() => setOpen(null)} ask={(action) => setAsk({ ids: [open.id], action })} />}
      {ask && <Decide {...ask} onClose={(done) => { setAsk(null); if (done) { setOpen(null); setPicked([]); } }} />}
    </>
  );
}
function LeakDrawer({ r, onClose, ask }: { r: Leak; onClose: () => void; ask: (a: Do) => void }) {
  const c = r.credential, person = usePerson(), decided = Boolean(r.decision) || r.detection_status !== "active";
  return (
    <Dialog open side onClose={onClose} face={<PlatformTile name={c?.platform ?? r.code_host} type={c?.type} className="size-12" />} title={r.secret_type} about={`${HOST[r.code_host] ?? human(r.code_host)}, ${r.repository_path}`}
      footer={r.detection_status === "fixed" || r.decision === "false_alarm" || r.decision === "accepted" || r.remediated_at ? <Button onClick={() => ask("undecided")}>Back to review</Button> : <><Button onClick={() => ask("false_alarm")}>False alarm</Button><Button onClick={() => ask("accepted")}>Accept the risk</Button>{!decided && <Button onClick={() => ask("real")}>It is real</Button>}<Button look="primary" onClick={() => ask("fixed")}><Check />It is replaced</Button></>}>
      <Rows className="gap-y-5 sm:grid-cols-[11rem_1fr]" items={[
        ["Severity", <Severity key="s" value={r.severity} />, WarningIcon], ["Works", <Works key="w" value={r.verification} />, PulseIcon], ...(r.decision ? [["Decided", <span key="d"><Status value={r.decision} /> <span className="text-ink-2">by {person(r.decided_by)}, {ago(r.decided_at)}</span></span>, SpinnerIcon] as Row] : []),
        ["Piece of it", <code key="r" className="text-sm">{r.redacted}</code>, KeyIcon], ["File", <span key="f" className="break-all">{r.file_path}{r.line_number && `, line ${r.line_number}`}</span>, FileCodeIcon], ["Branch", r.branch, GitBranchIcon], ["Commit", r.commit_hash && <code key="c" className="text-sm">{r.commit_hash}</code>, GitCommitIcon], ["Written by", <Who key="who" value={r.committer_email} none="Not known" />, UserIcon],
        ...(c ? [["Credential", <span key="cr" className="flex items-center gap-2.5"><PlatformTile name={c.platform} type={c.type} className="size-7" /><Link href={`/records/${c.id}`} className="min-w-0 break-all font-medium hover:underline">{c.name}</Link></span>, FingerprintIcon] as Row, ["Belongs to", c.holder_id && <span key="h"><Link href={`/records/${c.holder_id}`} className="hover:underline">{c.holder_name}</Link>{c.holder_privileged && <Badge tone="bad" className="ml-2">Administrator</Badge>}</span>, IdentificationBadgeIcon] as Row] : [["Credential", "Does not match anything that was read", FingerprintIcon] as Row]),
        ["Found", `${dateTime(r.detected_at)}, by ${human(r.scanner_name)}`, CalendarBlankIcon], ["Seen in", plural(r.places, "place"), CodeIcon],
      ]} />
      {r.decision_note && <Said>{r.decision_note}</Said>}
      <h3 className="mb-4 mt-8 text-md">What to do</h3>
      <Steps steps={[{ title: "Make a new secret", detail: c ? `On ${c.holder_name ?? c.name}, and give it to what uses it.` : "Where this one came from, and give it to what uses it." }, { title: "Revoke the old one", detail: "This is the step that counts. Until then anybody who has the code can use it." }, { title: "Keep it out of the code", detail: "Read it from a secret store when the program starts." }, { title: "Look for signs of misuse", detail: c?.holder_id ? "Check what the identity did since the day it was found." : "Check the logs of the service it belongs to." }]} />
      {c?.holder_id && <LinkButton size="sm" className="mt-5" href={`/activity?identity=${c.holder_id}&window=30d`}>See what it did</LinkButton>}
    </Dialog>
  );
}
