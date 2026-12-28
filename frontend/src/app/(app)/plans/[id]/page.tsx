"use client";
import { CalendarBlankIcon, CalendarCheckIcon, CopyIcon, IdentificationBadgeIcon, PlugsConnectedIcon, SealCheckIcon, UserIcon, WarningIcon } from "@phosphor-icons/react";
import { Check, CheckCircle2, Hand, MoreHorizontal, RefreshCw, Send, Undo2, UserCheck, XCircle } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { ago, date, dateTime, dayMonth, human, isoDay, plural, within } from "@/lib/format";
import { copyText, useAct, useCan, useGet, useMe, useNames } from "@/lib/hooks";
import type { PlanFull } from "@/lib/types";
import { PlatformTile } from "@/components/brand";
import { FindingDrawer, PersonSelect, Steps } from "@/components/finding";
import { Severity, Status, TypeTag, usePerson, Who } from "@/components/labels";
import { Avatar, Button, Confirm, Dialog, Field, IconButton, Input, Load, Menu, Note, Page, Panel, Rows, Textarea, Tile } from "@/components/ui";
import { Gain } from "@/components/told";
import { Way } from "@/components/way";

const STAGES: [string, string[]][] = [["Written", ["draft", "rejected"]], ["Approved", ["in_review"]], ["Carried out", ["approved", "not_fixed"]], ["Proved", ["applied"]]];
const EVENT: Record<string, string> = { created: "Wrote the draft", submitted: "Sent it for approval", approved: "Approved it", rejected: "Sent it back", step_done: "Did a step", step_reopened: "Took a step back", applied: "Carried it out", verified: "The next read shows it is fixed", not_fixed: "The next read shows it is still there", cancelled: "Cancelled it", assigned: "Assigned it", comment: "Wrote" };

const RISK: Record<string, [name: string, say: string, hue: number]> = { low: ["Low risk", "Easy to undo.", 145], medium: ["Some risk", "Test it first, then carry it out.", 62], high: ["High risk", "It can stop something that is in use.", 25] };

export default function PlanPage() {
  const { id } = useParams<{ id: string }>(), q = useGet<PlanFull>(`/plans/${id}`, undefined, { keep: false, every: 60_000 });
  return <Load q={q} page>{(p) => <View p={p} />}</Load>;
}
function View({ p }: { p: PlanFull }) {
  const can = useCan(), write = can("write"), me = useMe().data!, person = usePerson(), [ask, setAsk] = useState<"" | "approve" | "reject" | "applied" | "cancel" | "assign">(""), [comment, setComment] = useState(""), [text, setText] = useState(""), [open, setOpen] = useState("");
  const act = useAct((v: Record<string, unknown>) => api.post(`/plans/${p.id}/actions`, v), { done: (_, v) => ({ submit: "Sent for approval", approve: "Approved", reject: "Sent back", applied: "Marked as carried out. The next read proves it.", cancel: "Cancelled", assign: "Saved", comment: "Comment added" } as Record<string, string>)[String(v.action)] ?? null, then: (_, v) => { setAsk(""); setComment(""); if (v.action === "comment") setText(""); } });
  const ended = ["verified", "cancelled"].includes(p.status), doing = p.status === "approved", left = p.steps.filter((s) => !s.done_at).length;
  const main = p.status === "draft" || p.status === "rejected" ? write && <Button look="primary" busy={act.isPending} onClick={() => act.mutate({ action: "submit" })}><Send />Send for approval</Button>
    : p.status === "in_review" ? p.can_approve && <><Button onClick={() => setAsk("reject")}><Undo2 />Send back</Button><Button look="primary" onClick={() => setAsk("approve")}><Check />Approve</Button></>
    : doing ? write && <Button look="primary" onClick={() => setAsk("applied")}><CheckCircle2 />I carried it out</Button> : p.status === "not_fixed" ? write && <Button look="primary" busy={act.isPending} onClick={() => act.mutate({ action: "submit" })}><RefreshCw />Send for approval again</Button> : null;
  const at = (e: string) => p.events.findLast((x) => x.event === e)?.at, cmds = p.steps.flatMap((s) => (s.command ? [s.command] : [])), all = p.steps.length, late = p.due_at && !ended && p.status !== "applied" && !within(p.due_at, 0);
  const notes = [`${person(p.created_by)}, ${dayMonth(p.created_at)}`, p.approvals >= p.required_approvals ? `${p.approvals} of ${p.required_approvals}${at("approved") ? `, ${dayMonth(at("approved")!)}` : ""}` : `${p.approvals} of ${p.required_approvals} approved`, p.applied_at ? `${person(p.applied_by)}, ${dayMonth(p.applied_at)}` : p.due_at ? <span className={late ? "text-bad-ink" : undefined}>{late ? "Was due" : "Due"} {dayMonth(p.due_at)}</span> : "No day set", p.status === "verified" ? "The finding is gone" : p.status === "not_fixed" ? <span className="text-bad-ink">Still there</span> : "By the next read"];
  return (
    <Page wide back={{ href: "/plans", label: "Fixes" }} face={<PlatformTile name={p.platform} type={p.type} className="size-12" />} title={p.title} about={<span className="flex flex-wrap items-center gap-2.5"><span>Fix #{p.number}</span><Status value={p.status} /></span>}
      actions={<>{main}{write && !ended && p.status !== "applied" && <Menu trigger={<IconButton label="More"><MoreHorizontal /></IconButton>} items={[{ label: "Assign and set a day", icon: <UserCheck />, onSelect: () => setAsk("assign") }, null, { label: "Cancel this fix", icon: <XCircle />, danger: true, onSelect: () => setAsk("cancel") }]} />}</>}>
      {p.status !== "cancelled" && <Way stops={STAGES.map(([name], i) => ({ name, note: notes[i] }))} now={p.status === "verified" ? 4 : STAGES.findIndex(([, s]) => s.includes(p.status))} />}
      {p.status === "in_review" && <Note tone="wait" icon={Hand} className="mb-5">{p.own ? "You wrote this, so somebody else has to approve it." : p.can_approve ? "This waits for you. Read what changes and what it affects, then decide." : `This waits for ${plural(p.required_approvals - p.approvals, "more approval")} from an administrator or operator.`}</Note>}
      {p.status === "applied" && <Note className="mb-5">Carried out by {person(p.applied_by)}, {ago(p.applied_at)}. The next complete read of {p.connection_name} shows whether it worked.</Note>}
      {p.status === "not_fixed" && <Note tone="bad" className="mb-5">After it was carried out, the finding is still there. Look at the steps again, or write a new fix.</Note>}
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
          {p.reason && <Panel title="Why"><p className="max-w-[85ch] whitespace-pre-line leading-[1.7] wrap-anywhere">{p.reason}</p></Panel>}
          <Panel title="Steps" about={doing ? "Tick each one when it is done." : "A person carries these out on the platform. Nothing runs from here."} actions={cmds.length > 1 && <Button size="sm" onClick={() => copyText(cmds.join("\n"), "All commands copied")}><CopyIcon />Copy all commands</Button>}>
            {all > 0 && (doing || p.steps.some((s) => s.done_at)) && <div className="mb-5"><p className="flex justify-between gap-3 text-sm text-ink-2"><span>{left ? `${left} of ${all} left` : "All done"}</span><span className="num">{Math.round(((all - left) / all) * 100)}%</span></p><span aria-hidden className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-[var(--track)]"><span className="block h-full rounded-full bg-good transition-[width] duration-300" style={{ width: `${((all - left) / all) * 100}%` }} /></span></div>}
            <Steps steps={p.steps} busy={act.isPending} onDone={doing && write ? (step, done) => act.mutate({ action: "step", step, done }) : undefined} />
          </Panel>
          <Panel title="What it fixes" about={p.findings.length > 1 && plural(p.findings.length, "finding")} body="px-3 pb-3 pt-3"><ul>{p.findings.map((f) => <li key={f.id}><button type="button" onClick={() => setOpen(f.id)} className="item flex w-full flex-wrap items-center gap-x-4 gap-y-1.5 rounded-md px-2 py-2.5 text-left transition-colors hover:bg-sunken"><span className="min-w-0 flex-1 basis-56"><span className="block font-medium wrap-anywhere">{f.rule_name}</span>{f.detail && <span className="line-clamp-2 text-sm text-ink-2 wrap-anywhere">{f.detail}</span>}</span><Severity value={f.severity} className="w-24" /><Status value={f.status} /></button></li>)}</ul></Panel>
          <Panel title="History and comments">
            <ol>{p.events.map((e, i) => { const said = typeof e.details?.comment === "string" && e.details.comment; return (
              <li key={i} className="group/h relative flex gap-3.5 pb-5 last:pb-0"><span aria-hidden className="absolute bottom-0 left-[15px] top-9 w-px bg-line group-last/h:hidden" /><Avatar name={person(e.actor)} className="size-8" />
                <div className="min-w-0 flex-1 pt-1"><p className="wrap-anywhere"><b className="font-medium">{person(e.actor)}</b> <span className="text-ink-2">{(EVENT[e.event] ?? human(e.event)).replace(/^./, (x) => x.toLowerCase())}{typeof e.details?.step === "string" && `: ${e.details.step}`}</span> <span className="whitespace-nowrap text-sm text-ink-3">{dateTime(e.at)}</span></p>{said && <p className="mt-2 w-fit max-w-full whitespace-pre-line rounded-md rounded-tl-xs bg-soft px-3.5 py-2.5 wrap-anywhere">{said}</p>}</div></li>); })}</ol>
            {write && <form className="mt-6 flex items-start gap-3.5 border-t pt-5" onSubmit={(e) => { e.preventDefault(); if (text.trim()) act.mutate({ action: "comment", comment: text }); }}><Avatar name={person(me.user.email)} className="size-8 max-sm:hidden" /><Textarea aria-label="Comment" rows={1} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a comment" className="min-h-9" /><Button type="submit" disabled={!text.trim() || act.isPending}>Send</Button></form>}
          </Panel>
        </div>
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 md:max-lg:grid-cols-2 md:max-lg:order-first lg:sticky lg:top-4">
          <Panel title={p.status === "verified" ? "How it ended" : p.status === "cancelled" ? "Cancelled" : "What it brings"} className="max-md:order-first">
            {p.status === "verified" ? <div className="flex gap-3.5"><Tile icon={SealCheckIcon} hue={145} className="size-11" /><div className="min-w-0"><p className="text-md font-medium">Fixed</p><p className="text-ink-2">A complete read showed that it is gone.</p></div></div>
              : p.status === "cancelled" ? <p className="text-ink-2">Nothing was changed. The findings stay open.</p>
              : p.score_now !== null ? <Gain now={p.score_now} after={p.score_after} /> : <p className="text-ink-2">It has no score yet. One comes with the next assessment.</p>}
            {!ended && <div className="mt-5 flex gap-3.5 border-t pt-5"><Tile icon={WarningIcon} hue={RISK[p.risk_level][2]} /><div className="min-w-0"><p className="font-medium">{RISK[p.risk_level][0]}</p><p className="text-sm text-ink-2">{RISK[p.risk_level][1]}</p></div></div>}
          </Panel>
          <Panel title="Details"><Rows className="grid-cols-[8.5rem_minmax(0,1fr)] gap-x-3 gap-y-4" items={[
            ["For", <Link key="f" href={`/records/${p.subject_id}`} className="font-medium wrap-anywhere hover:underline">{p.subject_name}</Link>, IdentificationBadgeIcon], ["Type", <TypeTag key="t" type={p.type} platform={p.platform} />, IdentificationBadgeIcon], ["Connection", <Link key="c" href={`/integrations/${p.connection_id}`} className="wrap-anywhere hover:underline">{p.connection_name}</Link>, PlugsConnectedIcon],
            ["Carried out by", <Who key="w" value={p.assigned_to} none="Nobody yet" />, UserIcon], ["Due", p.due_at ? <span key="d" className={late ? "text-bad-ink" : undefined}>{date(p.due_at)}{late && ", overdue"}</span> : "No day set", CalendarCheckIcon], ["Written", `${date(p.created_at)}, by ${person(p.created_by)}`, CalendarBlankIcon]]} /></Panel>
          {p.reviews.length > 0 && <Panel title="Reviews"><ul className="space-y-4">{p.reviews.map((r) => <li key={r.approver} className="flex gap-3"><Avatar name={person(r.approver)} className="size-8" /><div className="min-w-0"><p className="truncate font-medium">{person(r.approver)}</p><p className="flex items-center gap-1.5 text-sm text-ink-2">{r.decision === "approved" ? <CheckCircle2 aria-hidden className="size-4 text-good" /> : <Undo2 aria-hidden className="size-4" />}{r.decision === "approved" ? "Approved" : "Sent back"} {ago(r.decided_at)}</p>{r.comment && <p className="mt-1.5 wrap-anywhere">{r.comment}</p>}</div></li>)}</ul></Panel>}
          <Panel title="Also affected" about={p.affected.length ? "These use it and may stop working if something is missed." : undefined}>{p.affected.length ? <Affected items={p.affected} /> : <p className="text-ink-2">Nothing else that is known.</p>}</Panel>
        </div>
      </div>
      {(ask === "approve" || ask === "reject") && <Dialog open onClose={() => setAsk("")} title={ask === "approve" ? "Approve this fix" : "Send it back"} about={ask === "approve" ? "It can be carried out as soon as enough people approved." : "The writer changes it and sends it again."} footer={<><Button onClick={() => setAsk("")}>Cancel</Button><Button look="primary" busy={act.isPending} disabled={ask === "reject" && !comment.trim()} onClick={() => act.mutate({ action: ask, comment })}>{ask === "approve" ? "Approve" : "Send back"}</Button></>}><Field label={ask === "approve" ? "Comment" : "What has to change"} optional={ask === "approve"}><Textarea autoFocus rows={3} maxLength={2000} value={comment} onChange={(e) => setComment(e.target.value)} /></Field></Dialog>}
      <Confirm open={ask === "applied"} onClose={() => setAsk("")} busy={act.isPending} onYes={() => act.mutate({ action: "applied" })} title="Was it carried out" yes="Yes, it is done">{left > 0 && <p className="mb-2">{plural(left, "step")} {left === 1 ? "is" : "are"} not ticked yet. {left === 1 ? "It counts" : "They count"} as done then.</p>}The next complete read of {p.connection_name} proves it. If the finding is still there, this fix comes back.</Confirm>
      <Confirm open={ask === "cancel"} onClose={() => setAsk("")} busy={act.isPending} danger onYes={() => act.mutate({ action: "cancel" })} title="Cancel this fix" yes="Cancel the fix" no="Keep it">The findings stay open, and a new fix can be made for them.</Confirm>
      {ask === "assign" && <Assign p={p} busy={act.isPending} onClose={() => setAsk("")} save={(assigned_to, due) => act.mutate({ action: "assign", assigned_to, due_at: due ? new Date(`${due}T17:00:00`).toISOString() : null })} />}
      {open && <FindingDrawer id={open} onClose={() => setOpen("")} />}
    </Page>
  );
}
/** What uses it, six at first. */
function Affected({ items }: { items: PlanFull["affected"] }) {
  const n = useNames(), [all, setAll] = useState(false);
  return <><ul className="-mx-2">{(all ? items : items.slice(0, 6)).map((a) => <li key={a.id}><Link href={`/records/${a.id}`} className="item flex items-center gap-3 rounded-md px-2 py-2 transition-colors hover:bg-sunken"><PlatformTile name={a.platform} type={a.type} className="size-8" /><span className="min-w-0 flex-1 truncate font-medium">{a.name}</span><span className="max-w-[45%] shrink-0 truncate text-sm text-ink-3">{n.kind(a.type)}</span></Link></li>)}</ul>{items.length > 6 && <Button size="sm" look="quiet" className="-ml-2 mt-1" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${items.length}`}</Button>}</>;
}
function Assign({ p, save, busy, onClose }: { p: PlanFull; save: (who: string, due: string) => void; busy: boolean; onClose: () => void }) {
  const [who, setWho] = useState(p.assigned_to ?? ""), [due, setDue] = useState(p.due_at ? isoDay(new Date(p.due_at)) : "");
  return <Dialog open onClose={onClose} title="Assign and set a day" footer={<><Button onClick={onClose}>Cancel</Button><Button look="primary" busy={busy} onClick={() => save(who, due)}>Save</Button></>}><div className="grid gap-4 sm:grid-cols-2"><Field label="Carried out by"><PersonSelect value={who} onChange={setWho} /></Field><Field label="Due" optional><Input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field></div></Dialog>;
}
