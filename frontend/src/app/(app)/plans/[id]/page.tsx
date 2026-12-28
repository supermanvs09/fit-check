"use client";
import { CalendarBlankIcon, CalendarCheckIcon, ChartLineUpIcon, IdentificationBadgeIcon, PlugsConnectedIcon, UserIcon, UsersIcon, WarningIcon } from "@phosphor-icons/react";
import { Check, CheckCircle2, Hand, MoreHorizontal, RefreshCw, Send, Undo2, UserCheck, XCircle } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { ago, date, dateTime, human, isoDay, plural } from "@/lib/format";
import { useAct, useCan, useGet, useNames } from "@/lib/hooks";
import type { PlanFull } from "@/lib/types";
import { PlatformTile } from "@/components/brand";
import { FindingDrawer, PersonSelect, Steps } from "@/components/finding";
import { Score, Severity, Status, TypeTag, usePerson, Who } from "@/components/labels";
import { Avatar, Button, Confirm, Dialog, Field, IconButton, Input, Load, Menu, Note, Page, Panel, type Row, Rows, Textarea } from "@/components/ui";

const STAGES: [string, string[]][] = [["Written", ["draft", "rejected"]], ["Approved", ["in_review"]], ["Carried out", ["approved", "not_fixed"]], ["Proved", ["applied"]]];
/** Where the fix is on its way: four stops, the one that is next has an outline. */
function Way({ status }: { status: string }) {
  const now = status === "verified" ? 4 : status === "cancelled" ? -1 : STAGES.findIndex(([, s]) => s.includes(status));
  return <ol aria-label="Progress" className="mb-5 grid grid-cols-4 gap-px overflow-hidden rounded-lg border bg-line">{STAGES.map(([name], i) => { const done = i < now, on = i === now; return <li key={name} aria-current={on ? "step" : undefined} className={cn("flex items-center gap-2.5 bg-surface px-4 py-3 max-sm:flex-col max-sm:px-2 max-sm:text-sm", !done && !on && "text-ink-3")}><span aria-hidden className={cn("num grid size-6 shrink-0 place-items-center rounded-full border text-sm", done ? "border-transparent bg-good-soft text-good-ink" : on && "border-brand text-brand-ink")}>{done ? <Check className="size-3.5" /> : i + 1}</span>{name}<span className="sr-only">{done ? ", done" : on ? ", next" : ""}</span></li>; })}</ol>;
}
const EVENT: Record<string, string> = { created: "Wrote the draft", submitted: "Sent it for approval", approved: "Approved it", rejected: "Sent it back", step_done: "Did a step", step_reopened: "Took a step back", applied: "Carried it out", verified: "The next read shows it is fixed", not_fixed: "The next read shows it is still there", cancelled: "Cancelled it", assigned: "Assigned it", comment: "Wrote" };

export default function PlanPage() {
  const { id } = useParams<{ id: string }>(), q = useGet<PlanFull>(`/plans/${id}`, undefined, { keep: false, every: 60_000 });
  return <Load q={q} page>{(p) => <View p={p} />}</Load>;
}
function View({ p }: { p: PlanFull }) {
  const can = useCan(), write = can("write"), n = useNames(), person = usePerson(), [ask, setAsk] = useState<"" | "approve" | "reject" | "applied" | "cancel" | "assign">(""), [comment, setComment] = useState(""), [text, setText] = useState(""), [open, setOpen] = useState("");
  const act = useAct((v: Record<string, unknown>) => api.post(`/plans/${p.id}/actions`, v), { done: (_, v) => ({ submit: "Sent for approval", approve: "Approved", reject: "Sent back", applied: "Marked as carried out. The next read proves it.", cancel: "Cancelled", assign: "Saved", comment: "Comment added" } as Record<string, string>)[String(v.action)] ?? null, then: (_, v) => { setAsk(""); setComment(""); if (v.action === "comment") setText(""); } });
  const ended = ["verified", "cancelled"].includes(p.status), doing = p.status === "approved", left = p.steps.filter((s) => !s.done_at).length;
  const main = p.status === "draft" || p.status === "rejected" ? write && <Button look="primary" busy={act.isPending} onClick={() => act.mutate({ action: "submit" })}><Send />Send for approval</Button>
    : p.status === "in_review" ? p.can_approve && <><Button onClick={() => setAsk("reject")}><Undo2 />Send back</Button><Button look="primary" onClick={() => setAsk("approve")}><Check />Approve</Button></>
    : doing ? write && <Button look="primary" onClick={() => setAsk("applied")}><CheckCircle2 />I carried it out</Button> : p.status === "not_fixed" ? write && <Button look="primary" busy={act.isPending} onClick={() => act.mutate({ action: "submit" })}><RefreshCw />Send for approval again</Button> : null;
  return (
    <Page wide back={{ href: "/plans", label: "Fixes" }} face={<PlatformTile name={p.platform} type={p.type} className="size-12" />} title={p.title} about={<span className="flex flex-wrap items-center gap-2.5"><span>Fix #{p.number}</span><Status value={p.status} /></span>}
      actions={<>{main}{write && !ended && p.status !== "applied" && <Menu trigger={<IconButton label="More"><MoreHorizontal /></IconButton>} items={[{ label: "Assign and set a day", icon: <UserCheck />, onSelect: () => setAsk("assign") }, null, { label: "Cancel this fix", icon: <XCircle />, danger: true, onSelect: () => setAsk("cancel") }]} />}</>}>
      {p.status !== "cancelled" && <Way status={p.status} />}
      {p.status === "in_review" && <Note tone="wait" icon={Hand} className="mb-5">{p.own ? "You wrote this, so somebody else has to approve it." : p.can_approve ? "This waits for you. Read what changes and what it affects, then decide." : `This waits for ${plural(p.required_approvals - p.approvals, "more approval")} from an administrator or operator.`}</Note>}
      {p.status === "applied" && <Note className="mb-5">Carried out by {person(p.applied_by)}, {ago(p.applied_at)}. The next complete read of {p.connection_name} shows whether it worked.</Note>}
      {p.status === "not_fixed" && <Note tone="bad" className="mb-5">After it was carried out, the finding is still there. Look at the steps again, or write a new fix.</Note>}
      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_23rem]">
        <div className="grid grid-cols-1 gap-5">
          {p.reason && <Panel title="Why"><p className="whitespace-pre-line">{p.reason}</p></Panel>}
          <Panel title="Steps" about={doing ? `${left ? `${left} of ${p.steps.length} left` : "All done"}. Tick each one when it is done.` : "A person carries these out on the platform. Nothing runs from here."}><Steps steps={p.steps} busy={act.isPending} onDone={doing && write ? (step, done) => act.mutate({ action: "step", step, done }) : undefined} /></Panel>
          <Panel title="What it fixes"><ul className="divide-y">{p.findings.map((f) => <li key={f.id} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 py-3 first:pt-0 last:pb-0"><div className="min-w-0 flex-1 basis-56"><button type="button" onClick={() => setOpen(f.id)} className="text-left font-medium hover:underline">{f.rule_name}</button><p className="text-sm text-ink-2">{f.detail}</p></div><Severity value={f.severity} className="w-24" /><Status value={f.status} /></li>)}</ul></Panel>
          <Panel title="Conversation"><ul className="space-y-5">{p.events.map((e, i) => <li key={i} className="flex gap-3"><Avatar name={person(e.actor)} className="size-8" /><div className="min-w-0"><p><span className="font-medium">{person(e.actor)}</span> <span className="text-ink-2">{(EVENT[e.event] ?? human(e.event)).replace(/^./, (x) => x.toLowerCase())}{typeof e.details?.step === "string" && `: ${e.details.step}`}</span></p>{typeof e.details?.comment === "string" && e.details.comment && <p className="mt-0.5 whitespace-pre-line">{e.details.comment}</p>}<p className="text-sm text-ink-3">{dateTime(e.at)}</p></div></li>)}</ul>
            {write && <form className="mt-6 flex items-start gap-2 border-t pt-5" onSubmit={(e) => { e.preventDefault(); if (text.trim()) act.mutate({ action: "comment", comment: text }); }}><Textarea aria-label="Comment" rows={1} value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a comment" className="min-h-9" /><Button type="submit" disabled={!text.trim() || act.isPending}>Send</Button></form>}</Panel>
        </div>
        <div className="grid grid-cols-1 gap-5">
          <Panel title="Details"><Rows className="grid-cols-[8.5rem_minmax(0,1fr)] gap-x-3 gap-y-4" items={[
            ["For", <Link key="f" href={`/records/${p.subject_id}`} className="break-words font-medium hover:underline">{p.subject_name}</Link>, IdentificationBadgeIcon], ["Type", <TypeTag key="t" type={p.type} platform={p.platform} />, IdentificationBadgeIcon], ["Connection", <Link key="c" href={`/integrations/${p.connection_id}`} className="hover:underline">{p.connection_name}</Link>, PlugsConnectedIcon],
            ...(p.score_now !== null && p.status !== "verified" ? [["Score", <span key="s" className="flex items-center gap-2"><Score value={p.score_now} />{p.score_after !== null && <><span aria-hidden className="text-ink-3">→</span><Score value={p.score_after} /></>}</span>, ChartLineUpIcon] as Row] : []), ["Risk", { low: "Low, easy to undo", medium: "Some, test it first", high: "High, can stop something" }[p.risk_level], WarningIcon],
            ["Approvals", `${p.approvals} of ${p.required_approvals}`, UsersIcon], ["Carried out by", <Who key="w" value={p.assigned_to} none="Nobody yet" />, UserIcon], ["Due", p.due_at ? date(p.due_at) : "No day set", CalendarCheckIcon], ["Written", `${date(p.created_at)}, by ${person(p.created_by)}`, CalendarBlankIcon]]} /></Panel>
          {p.reviews.length > 0 && <Panel title="Reviews"><ul className="space-y-4">{p.reviews.map((r) => <li key={r.approver}><p className="flex items-center gap-2">{r.decision === "approved" ? <CheckCircle2 aria-hidden className="size-4 text-good" /> : <Undo2 aria-hidden className="size-4 text-ink-3" />}<span className="min-w-0 truncate font-medium">{person(r.approver)}</span></p><p className="text-sm text-ink-2">{r.decision === "approved" ? "Approved" : "Sent back"} {ago(r.decided_at)}</p>{r.comment && <p className="mt-1">{r.comment}</p>}</li>)}</ul></Panel>}
          <Panel title="Also affected" about={p.affected.length ? "These use it and may stop working if something is missed." : undefined}>{p.affected.length ? <ul className="space-y-3">{p.affected.map((a) => <li key={a.id} className="flex items-center gap-2.5"><PlatformTile name={a.platform} type={a.type} className="size-7" /><Link href={`/records/${a.id}`} className="min-w-0 truncate hover:underline">{a.name}</Link><span className="ml-auto shrink-0 text-sm text-ink-3">{n.kind(a.type)}</span></li>)}</ul> : <p className="text-ink-2">Nothing else that is known.</p>}</Panel>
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
function Assign({ p, save, busy, onClose }: { p: PlanFull; save: (who: string, due: string) => void; busy: boolean; onClose: () => void }) {
  const [who, setWho] = useState(p.assigned_to ?? ""), [due, setDue] = useState(p.due_at ? isoDay(new Date(p.due_at)) : "");
  return <Dialog open onClose={onClose} title="Assign and set a day" footer={<><Button onClick={onClose}>Cancel</Button><Button look="primary" busy={busy} onClick={() => save(who, due)}>Save</Button></>}><div className="grid gap-4 sm:grid-cols-2"><Field label="Carried out by"><PersonSelect value={who} onChange={setWho} /></Field><Field label="Due" optional><Input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field></div></Dialog>;
}
