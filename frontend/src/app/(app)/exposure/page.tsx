"use client";
import { CalendarBlankIcon, CodeIcon, FileCodeIcon, FingerprintIcon, GitBranchIcon, GitCommitIcon, IdentificationBadgeIcon, KeyIcon, PulseIcon, SpinnerIcon, UserIcon, WarningIcon } from "@phosphor-icons/react";
import { Check, FolderGit2, History, OctagonAlert, ShieldCheck, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";
import { ago, dateTime, human, plural } from "@/lib/format";
import { HOST, useAct, useCan, useGet, useParam } from "@/lib/hooks";
import type { Leak, Repo } from "@/lib/types";
import { PlatformTile } from "@/components/brand";
import { Said, Steps } from "@/components/finding";
import { Severity, Status, usePerson } from "@/components/labels";
import { FilterBar, ListTable, PickBar, useList, usePicked } from "@/components/lists";
import { Badge, Button, Dialog, Empty, Field, LinkButton, Load, Note, Page, Panel, Rows, Table, Tabs, Textarea, type Row } from "@/components/ui";

type Counts = { review: number; confirmed: number; fixed: number; dismissed: number; live: number };
type Do = "real" | "false_alarm" | "accepted" | "fixed" | "undecided";
const WORKS: Record<string, [string, "bad" | "good" | "neutral"]> = { live: ["Still works", "bad"], dead: ["No longer works", "good"], unknown: ["Not known if it works", "neutral"] };
const Works = ({ value }: { value: string }) => <Badge tone={WORKS[value]?.[1] ?? "neutral"}>{WORKS[value]?.[0] ?? human(value)}</Badge>;
const DONE: Record<Do, string> = { real: "Confirmed as a real secret", false_alarm: "Marked as a false alarm", accepted: "Risk accepted", fixed: "Marked as fixed", undecided: "Back to review" };

export default function Exposure() {
  const [tab, setTab] = useParam("view", "review"), can = useCan();
  if (!can("exposure")) return <Page title="Exposed secrets"><Panel><Empty title="Only administrators see this" icon={ShieldCheck}>This list says where working secrets are, so it stays with the people who can revoke them.</Empty></Panel></Page>;
  return (
    <Page wide title="Exposed secrets" about="Keys, tokens and passwords that a scanner found in source code. Only a short piece of each is kept, never the secret.">
      {tab === "code" ? <><LeakTabs tab={tab} set={setTab} /><Repos /></> : <Leaks tab={tab} set={setTab} />}
    </Page>
  );
}
const LeakTabs = ({ tab, set, c }: { tab: string; set: (v: string) => void; c?: Counts }) => <Tabs label="Which secrets" value={tab} onChange={set} items={[{ key: "review", label: "To look at", count: c?.review }, { key: "confirmed", label: "Real", count: c?.confirmed }, { key: "fixed", label: "Fixed", count: c?.fixed }, { key: "dismissed", label: "Put aside", count: c?.dismissed }, { key: "code", label: "Repositories" }]} />;
function Leaks({ tab, set }: { tab: string; set: (v: string) => void }) {
  const list = useList<Leak, Counts>("/exposure", { fixed: { view: tab }, fields: [{ key: "works", param: "verification", label: "Does it work", options: [["live", "Yes"], ["dead", "No"], ["unknown", "Not known"]] }, { key: "history", label: "Where", options: [["0", "In the code now"], ["1", "Only in the history"]], send: (v) => ({ in_history: v === "1" }) }] }), c = list.counts;
  const [picked, setPicked] = usePicked(list.key), [open, setOpen] = useState<Leak | null>(null), [ask, setAsk] = useState<{ ids: string[]; action: Do } | null>(null);
  return (
    <>
      <LeakTabs tab={tab} set={set} c={c} />
      {tab === "review" && Boolean(c?.live) && <Note tone="bad" icon={OctagonAlert} className="mt-4">{plural(c!.live, "secret")} in your code {c!.live === 1 ? "still works" : "still work"}. Replace {c!.live === 1 ? "it" : "them"} before anything else.</Note>}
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
function Decide({ ids, action, onClose }: { ids: string[]; action: Do; onClose: (done?: boolean) => void }) {
  const [note, setNote] = useState(""), save = useAct(() => api.post("/exposure/actions", { ids, action, note }), { done: DONE[action], then: () => onClose(true) }), n = ids.length > 1 ? `${ids.length} secrets` : "This secret";
  const W: Record<Do, [string, string, string]> = { real: [`${n} ${ids.length > 1 ? "are" : "is"} real`, "It stays on the list, and the credential keeps losing points until it is replaced.", "Confirm"], false_alarm: ["Not a secret", "It is not reported again.", "Mark as a false alarm"], accepted: ["Accept the risk", "It is put aside with your reason.", "Accept the risk"], fixed: [`${n} ${ids.length > 1 ? "are" : "is"} replaced`, "Say so only after the old secret was revoked. Taking it out of the code is not enough, because the history keeps it.", "Mark as fixed"], undecided: ["Look at it again", "It goes back to the list of secrets to look at.", "Back to review"] };
  return <Dialog open onClose={() => onClose()} title={W[action][0]} about={W[action][1]} footer={<><Button onClick={() => onClose()}>Cancel</Button><Button look="primary" busy={save.isPending} disabled={action === "accepted" && !note.trim()} onClick={() => save.mutate()}>{W[action][2]}</Button></>}><Field label="Note" optional={action !== "accepted"}><Textarea rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></Field></Dialog>;
}
function LeakDrawer({ r, onClose, ask }: { r: Leak; onClose: () => void; ask: (a: Do) => void }) {
  const c = r.credential, person = usePerson(), decided = Boolean(r.decision) || r.detection_status !== "active";
  return (
    <Dialog open side onClose={onClose} title={r.secret_type} about={`${HOST[r.code_host] ?? human(r.code_host)}, ${r.repository_path}`}
      footer={r.detection_status === "fixed" || r.decision === "false_alarm" || r.decision === "accepted" || r.remediated_at ? <Button onClick={() => ask("undecided")}>Back to review</Button> : <><Button onClick={() => ask("false_alarm")}>False alarm</Button><Button onClick={() => ask("accepted")}>Accept the risk</Button>{!decided && <Button onClick={() => ask("real")}>It is real</Button>}<Button look="primary" onClick={() => ask("fixed")}><Check />It is replaced</Button></>}>
      <Rows className="gap-y-5 sm:grid-cols-[11rem_1fr]" items={[
        ["Severity", <Severity key="s" value={r.severity} />, WarningIcon], ["Works", <Works key="w" value={r.verification} />, PulseIcon], ...(r.decision ? [["Decided", <span key="d"><Status value={r.decision} /> <span className="text-ink-2">by {person(r.decided_by)}, {ago(r.decided_at)}</span></span>, SpinnerIcon] as Row] : []),
        ["Piece of it", <code key="r" className="text-sm">{r.redacted}</code>, KeyIcon], ["File", <span key="f" className="break-all">{r.file_path}{r.line_number && `, line ${r.line_number}`}</span>, FileCodeIcon], ["Branch", r.branch, GitBranchIcon], ["Commit", r.commit_hash && <code key="c" className="text-sm">{r.commit_hash}</code>, GitCommitIcon], ["Written by", r.committer_email, UserIcon],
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
function Repos() {
  const q = useGet<Repo[]>("/repositories"), scan = useAct((r: Repo) => api.post(`/repositories/${r.id}/history`, {}), { done: "Asked for. The scanner takes it with its next run." });
  return (
    <div className="mt-4 space-y-4">
      <Note>Your scanner delivers what it finds. Asking for the whole history puts a repository in its queue.</Note>
      <Panel body="p-0"><Load q={q}>{(d) => d.length === 0 ? <Empty title="No repositories yet" icon={FolderGit2}>They appear when the scanner reports for the first time.</Empty> : (
        <Table label="Repositories" head={["Repository", "Open", "Found in all", "Last scanned", "History", { label: "", className: "w-40" }]}>{d.map((r) => <tr key={r.id}><td><div className="flex items-center gap-3"><PlatformTile name={r.code_host} tip /><div className="min-w-0"><p className="truncate font-medium">{r.path}</p><p className="text-sm text-ink-2">{r.default_branch}, {r.is_private ? "private" : "public"}</p></div></div></td><td className="num">{r.open || <span className="text-ink-3">–</span>}</td><td className="num text-ink-2">{r.total || "–"}</td><td className="whitespace-nowrap text-ink-2">{r.last_scanned_at ? ago(r.last_scanned_at) : "Never"}</td><td className="text-ink-2">{r.history_status === "done" ? `Searched ${ago(r.history_at)}` : r.history_status === "queued" ? "In the queue" : r.history_status === "running" ? "Searching now" : r.history_status === "failed" ? "Failed" : "Not searched"}</td><td className="text-right">{!["queued", "running"].includes(r.history_status ?? "") && <Button size="sm" busy={scan.isPending && scan.variables?.id === r.id} onClick={() => scan.mutate(r)}><History />{r.history_status === "done" ? "Search again" : "Search history"}</Button>}</td></tr>)}</Table>)}</Load></Panel>
    </div>
  );
}
