"use client";
import { ArrowsClockwiseIcon, LightningIcon, ArrowSquareOutIcon, CalendarBlankIcon, ClipboardTextIcon, CopyIcon, DotsThreeVerticalIcon, FolderSimpleIcon, MagnifyingGlassIcon, PauseIcon, SealCheckIcon, ShieldCheckIcon, UserIcon, UsersIcon, WarningDiamondIcon, type Icon } from "@phosphor-icons/react";
import { ArrowRight, CalendarClock, Check, ShieldCheck, StickyNote, UserCheck, Wrench } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { ago, dateTime, human, inDays, isoDay, plural } from "@/lib/format";
import { copyText, useAct, useCan, useDebounced, useGet, useNames } from "@/lib/hooks";
import type { Finding, FindingFull, PageOf, Person, Step } from "@/lib/types";
import { PlatformTile } from "./brand";
import { Command } from "./command";
import { QuickDialog, QuickLink } from "./quick";
import { Owner, Severity, Status, TypeTag, Who } from "./labels";
import { Chain, Facts, Harm, Outcome, Repair, ticket } from "./told";
import { Badge, Button, Checkbox, Dialog, Field, IconButton, Input, LinkButton, Loading, Menu, Panel, Problem, Rows, Select, Tabs, Textarea, type Row } from "./ui";

/** Text about this one thing, on a pale ground. */
export const Said = ({ children, className }: { children: React.ReactNode; className?: string }) => <div className={cn("mt-7 whitespace-pre-line rounded-lg border border-line/70 bg-soft px-4 py-3.5 leading-relaxed", className)}>{children}</div>;

/** What to do, in order. With `onDone` each step can be ticked. */
export function Steps({ steps, onDone, busy }: { steps: Step[]; onDone?: (i: number, done: boolean) => void; busy?: boolean }) {
  if (!steps.length) return <p className="text-ink-2">Nobody has written steps for this yet.</p>;
  return (
    <ol>
      {steps.map((s, i) => (
        <li key={i} className="group/s relative flex gap-4 pb-6 last:pb-0"><span aria-hidden className="absolute bottom-1 left-[13px] top-9 w-px bg-line group-last/s:hidden" />
          {onDone ? <span className="grid size-7 shrink-0 place-items-center"><Checkbox hidden label={`Step ${i + 1} is done`} checked={Boolean(s.done_at)} disabled={busy} onChange={(v) => onDone(i, v)} /></span> : <span className={cn("num grid size-7 shrink-0 place-items-center rounded-full border text-sm font-medium", s.done_at ? "border-transparent bg-good-soft text-good-ink" : "bg-surface")}>{s.done_at ? <Check className="size-4" aria-label="Done" /> : i + 1}</span>}
          <div className="min-w-0 flex-1 pt-0.5">
            <p className={cn("font-medium wrap-anywhere", s.done_at && "text-ink-2")}>{s.title}</p>
            {s.detail && <p className="text-ink-2 wrap-anywhere">{s.detail}</p>}
            {s.command && <Command>{s.command}</Command>}
            {s.done_by && <p className="mt-1.5 text-sm text-ink-3">Done by <Who value={s.done_by} bare />{s.done_at && `, ${ago(s.done_at)}`}</p>}
          </div>
        </li>
      ))}
    </ol>
  );
}

export const PersonSelect = ({ value, onChange, none = "Nobody yet", ...p }: { value: string; onChange: (v: string) => void; none?: string } & Omit<React.ComponentProps<typeof Select>, "value" | "onChange">) => {
  const [text, setText] = useState(""), people = useGet<Person[]>("/people", undefined, { stale: 60_000 }).data ?? [], many = people.length >= 100, word = useDebounced(text.trim(), 250), found = useGet<Person[]>(many && word ? "/people" : null, { search: word }, { stale: 60_000 }).data ?? people, id = useId();
  // In a large company nobody scrolls through thousands of names: a part of the name or the address finds them.
  if (many) return <><Input list={id} placeholder={none} aria-label={p["aria-label"]} disabled={p.disabled} defaultValue={value} onChange={(e) => { setText(e.target.value); onChange(found.some((x) => x.email === e.target.value) ? e.target.value : ""); }} autoComplete="off" /><datalist id={id}>{found.map((x) => <option key={x.email} value={x.email}>{x.full_name || x.email}</option>)}</datalist></>;
  return <Select value={value} onChange={(e) => onChange(e.target.value)} {...p}><option value="">{none}</option>{people.map((x) => <option key={x.email} value={x.email}>{x.full_name || x.email}</option>)}</Select>;
};

/** Turns findings into a fix that a second person approves. One fix per identity. */
export function PlanDialog({ ids, name, subjects, onClose }: { ids: string[]; name?: string; subjects: number; onClose: () => void }) {
  const router = useRouter(), [title, setTitle] = useState(""), [reason, setReason] = useState(""), [who, setWho] = useState(""), [due, setDue] = useState("");
  const save = useAct((submit: boolean) => api.post<{ plans: { id: string; title: string }[]; skipped: number }>("/plans", { finding_ids: ids, title, reason, assigned_to: who, due_at: due ? new Date(`${due}T17:00:00`).toISOString() : null, submit }), {
    done: (r, sent) => `${plural(r.plans.length, "fix", "fixes")} ${sent ? "sent for approval" : "saved as a draft"}${r.skipped ? `, ${r.skipped} already had one` : ""}`,
    then: (r) => { onClose(); router.push(r.plans.length === 1 ? `/plans/${r.plans[0].id}` : "/plans"); },
  });
  return (
    <Dialog open onClose={onClose} title={subjects > 1 ? `Make ${subjects} fixes` : "Make a fix"} about={subjects > 1 ? `One for each of the ${subjects} identities, with the steps written for it.` : name ? `For ${name}, with the steps written for it.` : "With the steps written for it."}
      footer={<><Button onClick={() => save.mutate(false)} disabled={save.isPending}>Save as draft</Button><Button look="primary" busy={save.isPending} onClick={() => save.mutate(true)}>Send for approval</Button></>}>
      <div className="space-y-4">
        {subjects === 1 && <Field label="Title" optional help="Left empty, it says what is fixed."><Input maxLength={255} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>}
        <Field label="Why now" optional help="The person who approves reads this."><Textarea rows={3} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <div className="grid gap-4 sm:grid-cols-2"><Field label="Carried out by" optional><PersonSelect value={who} onChange={setWho} /></Field><Field label="Due" optional><Input type="date" min={isoDay(new Date())} value={due} onChange={(e) => setDue(e.target.value)} /></Field></div>
        <p className="text-sm text-ink-2">Nothing changes on the platform by itself. A person carries out the steps, and the next complete read proves that it worked.</p>
      </div>
    </Dialog>
  );
}

export type FindingAct = "accept" | "pause" | "assign" | "note" | "reopen";
/** Accept, pause, assign or note, for one finding or many. */
export function FindingActDialog({ ids, act, now, onClose }: { ids: string[]; act: FindingAct; now?: string | null; onClose: () => void }) {
  const [text, setText] = useState(act === "note" ? now ?? "" : ""), [who, setWho] = useState(act === "assign" ? now ?? "" : ""), [until, setUntil] = useState(inDays(30));
  const save = useAct(() => api.post("/posture/findings/actions", { ids, action: act, ...(act === "assign" ? { assigned_to: who } : { reason: text }), ...(act === "pause" && { until: new Date(`${until}T12:00:00`).toISOString() }) }), { done: { accept: "Risk accepted", pause: "Paused", assign: who ? "Assigned" : "Nobody assigned", note: "Note saved", reopen: "Open again" }[act], then: onClose });
  const many = ids.length > 1 ? ` ${ids.length} findings` : "";
  const W = { accept: [`Accept the risk${many && ` of${many}`}`, "It stops lowering the score. The reason stays in the record.", "Accept the risk"], pause: [`Pause${many || " this finding"}`, "It comes back on the day you choose.", "Pause"], assign: [`Assign${many || " this finding"}`, "", "Assign"], note: ["Write a note", "Everybody who opens this finding sees it.", "Save note"], reopen: [`Open${many || " this finding"} again`, "It counts in the score again.", "Open again"] }[act];
  return (
    <Dialog open onClose={onClose} title={W[0]} about={W[1] || undefined}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        {act === "assign" ? <Field label="Person"><PersonSelect value={who} onChange={setWho} none="Nobody" /></Field> : <Field label={act === "note" ? "Note" : "Reason"} optional={act === "reopen"}><Textarea autoFocus rows={3} maxLength={1000} required={act === "accept" || act === "pause"} value={text} onChange={(e) => setText(e.target.value)} /></Field>}
        {act === "pause" && <Field label="Until"><Input type="date" required min={inDays(1)} max={inDays(364)} value={until} onChange={(e) => setUntil(e.target.value)} /></Field>}
        <div className="flex justify-end gap-2"><Button onClick={onClose}>Cancel</Button><Button type="submit" look="primary" busy={save.isPending} disabled={(act === "accept" || act === "pause") && !text.trim()}>{W[2]}</Button></div>
      </form>
    </Dialog>
  );
}

/** Says that one click would do, once somebody has set it up. */
export const QuickHint = ({ f }: { f: FindingFull }) => (f.one_click_off && !f.plan ? <p className="flex gap-3 border-t px-5 py-4 text-sm text-ink-2"><LightningIcon aria-hidden className="mt-px size-4.5 shrink-0 text-ink-3" /><span>This can also be fixed in one click, but {f.connection_name} is not set up for it. <QuickLink f={f} /></span></p> : null);
export const Seen = ({ f }: { f: FindingFull }) => <Status value={f.status} label={f.status === "open" ? `Open, seen in ${plural(f.scan_count || 1, "read")}` : undefined} />;

/** What can be done with a finding, in the drawer and on its page. */
export function useFinding(f: FindingFull | undefined) {
  const can = useCan(), [act, setAct] = useState<FindingAct | "plan" | "quick" | "">(""), open = f?.status === "open", held = f?.status === "accepted" || f?.status === "suppressed", write = can("write");
  return {
    open, held,
    main: f && (held ? write && <Button look="primary" onClick={() => setAct("reopen")}>Open again</Button> : open && (f.plan && f.plan.status !== "not_fixed" ? <LinkButton look="primary" href={`/plans/${f.plan.id}`}><Wrench />Open fix #{f.plan.number}</LinkButton> : write && (f.one_click ? <><Button onClick={() => setAct("plan")}><span className="max-sm:hidden">Start guided fix</span><span className="sm:hidden">Guided fix</span></Button><Button look="primary" onClick={() => setAct("quick")}><LightningIcon weight="fill" />Fix in one click</Button></> : <Button look="primary" onClick={() => setAct("plan")}>Start guided fix<ArrowRight /></Button>))),
    copy: f && <Button onClick={() => copyText(ticket(f, `${location.origin}/findings/${f.id}`), "Copied, ready to paste into a ticket")}><CopyIcon /><span>Copy<span className="max-sm:sr-only"> for a ticket</span></span></Button>,
    menu: f && write && <Menu trigger={<IconButton label="More"><DotsThreeVerticalIcon weight="bold" className="!size-5" /></IconButton>} items={[
      { label: "Assign", icon: <UserCheck />, onSelect: () => setAct("assign") }, { label: "Write a note", icon: <StickyNote />, onSelect: () => setAct("note") },
      ...(open ? [null, { label: "Pause until a date", icon: <CalendarClock />, onSelect: () => setAct("pause") }, { label: "Accept the risk", icon: <ShieldCheck />, onSelect: () => setAct("accept") }] : [])]} />,
    planning: act === "plan" && f ? <PlanDialog ids={[f.id]} name={f.subject_name} subjects={1} onClose={() => setAct("")} /> : null,
    asking: act === "quick" && f ? <QuickDialog ids={[f.id]} onClose={() => setAct("")} onGuided={() => setAct("plan")} /> : act && act !== "plan" && act !== "quick" && f ? <FindingActDialog ids={[f.id]} act={act} now={act === "note" ? f.notes : f.assigned_to} onClose={() => setAct("")} /> : null,
  };
}

export function FindingFacts({ f, className }: { f: FindingFull; className?: string }) {
  return <Rows className={className} items={[
    ["Severity", <Severity key="sv" value={f.severity} />, WarningDiamondIcon], ["Kind", <TypeTag key="t" type={f.type} platform={f.platform} />, FolderSimpleIcon],
    ["Owner", <Owner key="ow" team={f.owner_team} />, UsersIcon], ["Assigned to", <Who key="as" value={f.assigned_to} />, UserIcon],
    ["First seen", <span key="fs" title={dateTime(f.first_seen)}>{ago(f.first_seen)}</span>, CalendarBlankIcon], ["Seen in", plural(f.scan_count || 1, "read"), ArrowsClockwiseIcon],
    ...(f.controls && f.controls.of > 0 ? [["Guardrails met", <span key="c" className="num">{f.controls.met} of {f.controls.of}</span>, SealCheckIcon] as Row] : []), ...(f.notes ? [["Note", <span key="n" className="whitespace-pre-line [overflow-wrap:anywhere]">{f.notes}</span>, ClipboardTextIcon] as Row] : []),
  ]} />;
}
/** Who else acts through it. Long lists start short. */
export function FindingHit({ f }: { f: FindingFull }) {
  const n = useNames(), [all, setAll] = useState(false), list = all ? f.affected_subjects : f.affected_subjects.slice(0, 6), rest = f.affected_count - f.affected_subjects.length;
  if (!f.affected_subjects.length) return <p className="text-ink-2">{f.affected_count ? `${plural(f.affected_count, "other identity", "other identities")} act through it.` : "Nobody else acts through it."}</p>;
  return (
    <>
      <ul className="-mx-2">{list.map((x) => <li key={x.id}><Link href={`/records/${x.id}`} className="item group flex items-center gap-3 rounded-md px-2 py-2 transition-colors hover:bg-sunken"><PlatformTile name={x.platform} type={x.type} className="size-8" /><span className="min-w-0 flex-1 truncate font-medium group-hover:underline" title={x.name}>{x.name}</span><span className="shrink-0 text-sm text-ink-2">{n.kind(x.type)}</span></Link></li>)}</ul>
      {f.affected_subjects.length > 6 && <Button size="sm" look="quiet" className="mt-1" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${f.affected_subjects.length}`}</Button>}
      {rest > 0 && <p className="mt-2 text-sm text-ink-2">and {plural(rest, "other")} that {rest === 1 ? "is" : "are"} not listed here</p>}
    </>
  );
}
/** What else is wrong with the same identity, and one fix for all of it. */
export function FindingMore({ f }: { f: FindingFull }) {
  const q = useSame(f), can = useCan(), [open, setOpen] = useState(false), rows = q.data?.data ?? [], total = q.data?.pagination.total_count ?? 0, others = rows.filter((x) => x.id !== f.id), free = rows.filter((x) => x.status === "open" && (!x.plan || x.plan.status === "not_fixed"));
  if (!q.data) return <Loading rows={3} className="p-0" />;
  if (!others.length) return <p className="text-ink-2">Nothing else is wrong with it.</p>;
  return (
    <>
      {can("write") && free.length > 1 && <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-md bg-soft px-4 py-3"><p className="min-w-0 flex-1 basis-56 text-ink-2">{plural(free.length, "finding")} of {f.subject_name} can go into one fix.</p><Button size="sm" onClick={() => setOpen(true)}><Wrench />Fix them together</Button></div>}
      <ul className="-mx-2">{others.map((x) => <li key={x.id}><Link href={`/findings/${x.id}`} className="item group flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md px-2 py-2.5 transition-colors hover:bg-sunken"><span className="min-w-0 flex-1 basis-60"><span className="block font-medium wrap-anywhere group-hover:underline">{x.rule_name}</span>{x.detail && <span className="line-clamp-2 text-sm text-ink-2 wrap-anywhere">{x.detail}</span>}</span><Severity value={x.severity} className="w-24" />{x.plan ? <span className="w-20 text-sm text-ink-2">Fix #{x.plan.number}</span> : <span className="w-20 text-sm text-ink-3 max-sm:hidden">No fix yet</span>}</Link></li>)}</ul>
      {total > rows.length && <LinkButton size="sm" look="quiet" className="mt-2" href={`/findings?q=${encodeURIComponent(f.subject_name)}`}>See all {total}</LinkButton>}
      {open && <PlanDialog ids={free.map((x) => x.id)} name={f.subject_name} subjects={1} onClose={() => setOpen(false)} />}
    </>
  );
}
const useSame = (f: FindingFull) => useGet<PageOf<Finding>>("/posture/findings", { subject_id: f.subject_id, status: "open", page_size: 25 });
/** What belongs to a finding, one tab each, so that none of it pushes the story down. */
export function FindingRest({ f, more = true }: { f: FindingFull; more?: boolean }) {
  const [tab, setTab] = useState("facts"), same = useSame(f), others = Math.max(0, (same.data?.pagination.total_count ?? 0) - (f.status === "open" ? 1 : 0));
  return (
    <Panel body="p-0">
      <Tabs label="More about this finding" value={tab} onChange={setTab} className="px-5 pt-1.5" items={[{ key: "facts", label: "Details" }, ...(more ? [{ key: "same", label: "Also wrong here", count: others }] : []), { key: "hit", label: "Acts through it", count: Math.max(f.affected_count, f.affected_subjects.length) }, { key: "std", label: "Standards", count: f.compliance_tags.length }, { key: "log", label: "History", count: f.history.length }]} />
      <div key={tab} className="fade-in p-5">{tab === "facts" ? <FindingFacts f={f} className="grid-cols-[8.5rem_minmax(0,1fr)] gap-y-4 md:grid-cols-[8.5rem_minmax(0,1fr)_8.5rem_minmax(0,1fr)]" /> : tab === "same" ? <FindingMore f={f} /> : tab === "hit" ? <FindingHit f={f} /> : tab === "std" ? <FindingStandards f={f} /> : <FindingLog f={f} />}</div>
    </Panel>
  );
}
export const FindingStandards = ({ f }: { f: FindingFull }) => (f.compliance_tags.length ? <ul className="flex flex-wrap gap-2">{f.compliance_tags.map((t) => <li key={t}><Badge>{t}</Badge></li>)}</ul> : <p className="text-ink-2">No standard asks for this. It is good practice.</p>);
const DID: Record<string, [string, Icon]> = { open: ["Open again", ArrowsClockwiseIcon], resolved: ["Fixed", SealCheckIcon], accepted: ["Risk accepted", ShieldCheckIcon], suppressed: ["Paused", PauseIcon] };
export const FindingLog = ({ f }: { f: FindingFull }) => (f.history.length ? <ol>{f.history.map((h) => { const [name, Sign] = !h.old_status ? ["Found", MagnifyingGlassIcon] as const : DID[h.new_status] ?? [human(h.new_status), SealCheckIcon]; return <li key={h.id} className="group/h relative flex gap-3.5 pb-5 last:pb-0"><span aria-hidden className="absolute bottom-0 left-[13px] top-8 w-px bg-line group-last/h:hidden" /><span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full border bg-surface text-ink-2"><Sign className="size-3.5" /></span><div className="min-w-0 pt-0.5"><p><b className="font-medium">{name}</b> <span className="text-sm text-ink-3"><Who value={h.changed_by} bare />, {dateTime(h.created_at)}</span></p>{h.reason && <p className="text-ink-2 [overflow-wrap:anywhere]">{h.reason}</p>}</div></li>; })}</ol> : <p className="text-ink-2">Nothing has happened since it was found.</p>);

/** One finding beside the list: what is wrong, how to fix it, the facts and what has happened. */
export function FindingDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useGet<FindingFull>(`/posture/findings/${id}`, undefined, { keep: false }), f = q.data, [tab, setTab] = useState("what"), x = useFinding(f);
  if (x.planning) return x.planning;
  return (
    <>
      <Dialog open side onClose={onClose} title={f?.title ?? "Finding"}
        tools={f && <><LinkButton size="sm" look="quiet" href={`/findings/${f.id}`}><ArrowSquareOutIcon />Open the full page</LinkButton>{x.menu}</>} footer={f && <>{x.copy}{x.main}</>}>
        {q.error ? <Problem error={q.error} retry={() => q.refetch()} className="mx-0" /> : !f ? <Loading rows={6} className="p-0" /> : (
          <>
            <div className="-mt-2 mb-5 flex flex-wrap items-center gap-x-4 gap-y-2"><Severity value={f.severity} /><Seen f={f} /><Link href={`/integrations/${f.connection_id}`} className="text-ink-2 hover:underline">{f.connection_name}</Link></div>
            <Tabs label="This finding" value={tab} onChange={setTab} className="-mx-4 px-4 sm:-mx-7 sm:px-7" items={[{ key: "what", label: "What is wrong" }, { key: "fix", label: "How to fix it" }, { key: "facts", label: "Details" }, { key: "same", label: "Also wrong here" }, { key: "log", label: "History", count: f.history.length }]} />
            <div key={tab} className="fade-in mt-6">
              {tab === "what" ? <><Chain f={f} down /><Facts f={f} className="mt-6" /><h3 className="mb-3 mt-7 text-md">What it can lead to</h3><Harm f={f} one /></>
                : tab === "fix" ? <><Outcome f={f} className="mb-6 rounded-lg border p-5" /><Repair f={f} bare /></>
                : tab === "facts" ? <><FindingFacts f={f} className="gap-y-4 sm:grid-cols-[11rem_1fr]" /><h3 className="mb-2 mt-7 text-md">Acts through it</h3><FindingHit f={f} /><h3 className="mb-3 mt-7 text-md">Standards</h3><FindingStandards f={f} /></>
                : tab === "same" ? <FindingMore f={f} /> : <FindingLog f={f} />}
            </div>
          </>
        )}
      </Dialog>
      {x.asking}
    </>
  );
}
