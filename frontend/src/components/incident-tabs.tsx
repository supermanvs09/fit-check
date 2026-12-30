"use client";
import { ArrowRightIcon, LightningIcon, RobotIcon, ShieldWarningIcon, UserIcon } from "@phosphor-icons/react";
import { Binoculars, Check, ChevronDown, ChevronUp, Info, StickyNote, Undo2, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { ago, country, dateTime, int, plural } from "@/lib/format";
import { useAct, useCan, useNames, useParam } from "@/lib/hooks";
import type { Fired, IncidentFull, Mitigation, Sev } from "@/lib/types";
import { PlatformTile } from "./brand";
import { Detail, lasted, moment, Priority, STAGE, Technique } from "./incident";
import { Handled } from "./incident-acts";
import { Severity, usePerson } from "./labels";
import { stepsOf, Told } from "./story";
import { Avatar, Badge, Button, Checkbox, Dialog, Empty, IconButton, LinkButton, Note, Panel, Segmented, Table, Textarea, Tip, type Tone } from "./ui";

/** What fired. The single logs behind it only where there is nothing else. */
export const chain = (d: IncidentFull) => { const real = d.alerts.filter((a) => !a.step); return real.length ? real : d.alerts; };
/** Mitigations and the end of an incident stand in the timeline, everything else the engine wrote down is a notification. */
const ANSWER = /mitig|execut|resolv|clos|merg|remediat|respon/i;
const engine = (v: string | null) => !v || v === "engine" || v === "system";
const useBy = () => { const person = usePerson(); return (v: string | null) => (engine(v) ? "your threat detection" : person(v)); };

/** The rest of a long list, asked for. */
function More({ all, shown, open, onOpen }: { all: number; shown: number; open: boolean; onOpen: (v: boolean) => void }) {
  if (all <= shown) return null;
  return <div className="border-t"><button type="button" aria-expanded={open} onClick={() => onOpen(!open)} className="item flex w-full items-center justify-center gap-1.5 rounded-b-lg px-5 py-3 font-medium text-brand-ink hover:bg-soft">{open ? <>See less<ChevronUp aria-hidden className="size-4" /></> : <>See more<ChevronDown aria-hidden className="size-4" /><span className="num font-normal text-ink-2">{int(all - shown)} more</span></>}</button></div>;
}

/* ---- Investigation ------------------------------------------------------------------------- */
export function Investigation({ d, can, go }: { d: IncidentFull; can: boolean; go: (tab: string) => void }) {
  return (
    <>
      <Affected d={d} can={can} />
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <Timeline d={d} />
        <div className="space-y-5"><Guide d={d} can={can} go={go} /><Notes d={d} can={can} /></div>
      </div>
      {d.related.length > 0 && <Panel className="mt-5" title="May belong together" about="Other incidents that share something with this one" body="p-0"><ul className="divide-y">{d.related.map((r) => <li key={r.id} className="pick flex flex-wrap items-center gap-x-3.5 gap-y-1 px-5 py-3.5"><Priority value={r.priority} /><span className="min-w-0 flex-1 basis-60"><Link href={`/incidents/${r.id}`} className="block truncate font-medium hover:underline">{r.title}</Link><span className="block truncate text-sm text-ink-2"><span className="num">{r.id}</span>{r.reason && `, ${r.reason[0].toLowerCase()}${r.reason.slice(1)}`}</span></span><Badge tone={r.state === "open" ? "bad" : "good"}>{r.state === "open" ? "Open" : "Resolved"}</Badge></li>)}</ul></Panel>}
    </>
  );
}
/** The account the incident is about: the one most of it was done with. */
const main = (d: IncidentFull) => d.accounts.find((a) => a.kind !== "ip") ?? d.accounts[0];
function Affected({ d, can }: { d: IncidentFull; can: boolean }) {
  const n = useNames(), a = main(d), rec = a?.record, steps = stepsOf(d), rest = d.accounts.filter((x) => x !== a), rules = [...new Set(d.alerts.filter((x) => x.actor === a?.name && x.rule_id).map((x) => x.rule_id!))], machines = new Set(d.hops.flatMap((h) => [h.source, h.target])).size;
  const Fact = (label: string, value: React.ReactNode, note?: string) => <div key={label} className="min-w-0"><dt className="text-sm text-ink-2">{label}</dt><dd><span className="figure block truncate text-lg">{value}</span>{note && <span className="block truncate text-sm text-ink-3">{note}</span>}</dd></div>;
  return (
    <section aria-label="Affected identity" className="panel mb-5 rounded-lg border bg-surface">
      <div className="flex flex-wrap items-center gap-x-10 gap-y-5 px-5 py-4">
        <div className="flex min-w-0 flex-1 basis-72 items-center gap-3.5">
          {rec?.sure ? <PlatformTile name={rec.platform} type={rec.type} className="size-11" /> : <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-lg bg-sunken text-ink-2"><UserIcon className="size-5" /></span>}
          <div className="min-w-0"><p className="text-sm text-ink-2">Affected identity</p>
            <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1"><span className="text-md font-semibold wrap-anywhere">{a ? rec ? <Link href={`/records/${rec.id}`} className="hover:underline">{a.name}</Link> : a.name : "Not told"}</span>{a && <Badge>{n.short(a.platform)}</Badge>}{rules.slice(0, 1).map((r) => <Tip key={r} text={rules.length > 1 ? rules.join(", ") : "What fired"}><code className="rounded-[5px] bg-sunken px-1.5 text-sm">{r}{rules.length > 1 && ` +${rules.length - 1}`}</code></Tip>)}</p>
            {rest.length > 0 && <Tip text={rest.slice(0, 20).map((x) => x.name).join(", ")}><span className="text-sm text-ink-2">and {plural(rest.length, "other account")}</span></Tip>}</div>
        </div>
        <dl className="grid grid-cols-2 gap-x-10 gap-y-4 max-sm:w-full sm:grid-cols-4">{Fact("Went on for", lasted(d.first_at, d.last_at))}{Fact("Signals", int(chain(d).length))}{Fact("Accounts", d.accounts.length)}{Fact("Machines", machines || "–")}</dl>
        {can && rec && <LinkButton size="sm" href={`/investigations?new=${rec.id}`}><Binoculars />Investigate the identity</LinkButton>}
      </div>
      {(d.summary || steps.length > 0) && <div className="border-t px-5 py-3.5">{d.summary ? <p className="max-w-[90ch] text-pretty">{d.summary}</p> : <Told d={d} />}</div>}
    </section>
  );
}

type Signal = { id: string; at: string | null; source: string; tone?: Sev | "good"; severity?: Sev; title: string; line: React.ReactNode; fired?: Fired };
const EDGE: Record<string, string> = { critical: "border-bad", high: "border-(--sev-high)", medium: "border-wait", low: "border-line-strong", good: "border-good" };
/** "Active Directory: Credential Attacks" says the platform twice. */
const sourceOf = (a: Fired) => a.source?.replace(/^[^:]{2,40}:\s*/, "").replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()) || (STAGE[a.stage] ?? STAGE[""])[0];
function lineOf(a: Fired) {
  if (a.detail) return a.detail;
  const e = a.entities ?? {}, on = e.from && e.to && e.from !== e.to ? `from ${e.from} on ${e.to}` : (e.to ?? e.target) ? `on ${e.to ?? e.target}` : e.from ? `from ${e.from}` : e.ip ? `from ${e.ip}${e.country ? `, ${country(e.country)}` : ""}` : "";
  return [[a.actor, on].filter(Boolean).join(" "), a.times > 1 && plural(a.times, "time")].filter(Boolean).join(", ");
}
function signals(d: IncidentFull, by: (v: string | null) => string, person: (v?: string | null) => string): Signal[] {
  const out: Signal[] = chain(d).map((a) => ({ id: a.id, at: a.first_at, source: sourceOf(a), tone: a.severity, severity: a.severity, title: a.rule_name, line: lineOf(a), fired: a }));
  for (const e of d.events) if (ANSWER.test(e.kind ?? "")) out.push({ id: e.id, at: e.at, source: "Response", tone: /fail/i.test(`${e.status} ${e.text}`) ? "high" : "good", title: e.text, line: `By ${by(e.by)}` });
  for (const m of d.actions) if (m.by_hand) out.push({ id: `hand/${m.id}`, at: m.by_hand.at, source: "Response", tone: "good", title: `${m.name}${m.target ? `: ${m.target}` : ""} ${m.by_hand.not_required ? "is not required" : "done by hand"}`, line: `${person(m.by_hand.by)}: ${m.by_hand.note}` });
  // Only where the engine says by when it wanted an answer.
  if (d.due_at && +new Date(d.due_at) < +new Date(d.resolved_at ?? Date.now())) out.push({ id: "late", at: d.due_at, source: "Response", tone: "medium", title: "SLA breached", line: `${d.priority} asked for an answer within ${lasted(d.first_at, d.due_at)}. The incident was still open.${d.state === "open" ? ` Owner: ${d.assigned ? person(d.assigned.to) : "nobody yet"}.` : ""}` });
  return out.sort((a, b) => (a.at ?? "9").localeCompare(b.at ?? "9"));
}
const FIRST = 12;
function Timeline({ d }: { d: IncidentFull }) {
  const n = useNames(), by = useBy(), person = usePerson(), [all, setAll] = useState(false), [open, setOpen] = useState<Fired | null>(null), rows = signals(d, by, person), who = main(d)?.name, sources = new Set(rows.map((r) => r.source)).size, list = all ? rows : rows.slice(0, FIRST);
  return (
    <Panel title="Correlated signals timeline" about={<>Signals from {plural(sources, "source")}{who && <> joined on the identity <b className="font-semibold text-ink">{who}</b></>}, oldest first</>} body="p-0 pt-1">
      {!rows.length ? <Empty title="No signals" icon={Info} className="py-8">Your threat detection wrote no single events for this incident.</Empty> : <ol className="px-5 pb-2">{list.map((r, i) => (
        <li key={r.id} className="relative flex gap-4 pb-5">
          {i < list.length - 1 && <span aria-hidden className="absolute bottom-[-3px] left-[7px] top-5 w-0.5 bg-line" />}
          <span aria-hidden className={cn("mt-[3px] size-4 shrink-0 rounded-full border-[3px] bg-surface", EDGE[r.tone ?? "low"])} />
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm [&_a]:py-0.5"><span className="num text-ink-2">{moment(r.at)}</span><Badge>{r.source}</Badge>{r.fired?.mitre_id && <Technique a={r.fired} bare />}{r.severity && <Severity value={r.severity} />}</p>
            <p className="mt-1 font-semibold wrap-anywhere">{r.fired ? <button type="button" onClick={() => setOpen(r.fired!)} className="text-left hover:underline">{r.title}</button> : r.title}</p>
            {r.line && <p className="text-ink-2 wrap-anywhere">{r.line}</p>}
          </div>
        </li>))}</ol>}
      <More all={rows.length} shown={FIRST} open={all} onOpen={setAll} />
      {open && <Dialog open side onClose={() => setOpen(null)} face={<PlatformTile name={open.platform} className="size-12" />} title={open.rule_name} about={d.title}><Detail a={open} accounts={d.accounts} names={n.platform} /></Dialog>}
    </Panel>
  );
}

/** Seven steps, the same for every incident. Under each stands what this incident says about it. */
function Guide({ d, can, go }: { d: IncidentFull; can: boolean; go: (tab: string) => void }) {
  const person = usePerson(), [now, setNow] = useState<Record<string, boolean>>({}), ticked = new Map(d.guide.map((g) => [g.step, g]));
  const save = useAct((v: { step: string; done: boolean }) => api.post(`/incidents/${d.id}/guide/${v.step}`, { done: v.done }).catch((e) => { setNow((x) => ({ ...x, [v.step]: !v.done })); throw e; }));
  const a = main(d), steps = chain(d), from = [...new Set(steps.flatMap((x) => [x.entities?.from, x.entities?.ip]).filter(Boolean))] as string[], first = steps[0], grew = steps.filter((x) => x.stage === "privilege_escalation" || x.stage === "persistence"), done = d.actions.length - d.left;
  const to = (tab: string, name: string) => <button type="button" onClick={() => go(tab)} className="item inline-flex items-center gap-1 font-medium text-brand-ink hover:underline">{name}<ArrowRightIcon aria-hidden className="size-3.5" /></button>;
  const STEPS: [key: string, title: string, help: string, here: React.ReactNode][] = [
    ["confirm", "Confirm the alert and the affected identity", "Check the account owner and whether the activity was expected.", a && (a.record ? <><Link href={`/records/${a.record.id}`} className="font-medium text-brand-ink hover:underline">{a.name}</Link>, {a.record.owner_team ? `looked after by ${a.record.owner_team}` : "no owner is known"}</> : `${a.name} is not in your inventory`)],
    ["timeline", "Review the correlated signals timeline", "Look for the order of events and the first signal.", first && `First signal: ${first.rule_name}, ${dateTime(first.first_at)}`],
    ["source", "Compare the source machine with approved admin sources", "A machine that is not used for administration should not be here.", from.length > 0 && `Seen here: ${from.slice(0, 3).join(", ")}${from.length > 3 ? ` and ${from.length - 3} more` : ""}`],
    ["changes", "Review recent privileged group and object changes", "Confirm each change has a matching change request.", grew.length > 0 && <>{plural(grew.length, "change")} in this incident. {to("events", "Triggered events")}</>],
    ["contain", "Contain: block the user or revoke the session", "What is done is kept in the audit log.", d.actions.length > 0 && <>{done} of {d.actions.length} mitigations done. {to("mitigation", "Mitigation")}</>],
    ["passwords", "Force a password reset if credentials may be exposed", "Do this after containment so the attacker cannot reuse the old password.", null],
    ["findings", "Record findings and update the incident status", "Note the root cause and what was changed.", d.notes.length ? `${plural(d.notes.length, "note")} written` : null],
  ];
  const on = (k: string) => now[k] ?? ticked.has(k), n = STEPS.filter(([k]) => on(k)).length;
  return (
    <Panel title="Guided investigation" actions={<span className="num text-sm font-medium text-ink-2">{n} of {STEPS.length}</span>}>
      <div role="progressbar" aria-label="Steps done" aria-valuemin={0} aria-valuemax={STEPS.length} aria-valuenow={n} className="-mt-1 h-1.5 overflow-hidden rounded-full bg-(--track)"><div className={cn("h-full rounded-full transition-[width] duration-300", n === STEPS.length ? "bg-good" : "bg-brand")} style={{ width: `${(n / STEPS.length) * 100}%` }} /></div>
      <ol className="mt-5 space-y-[18px]">{STEPS.map(([k, title, help, here]) => { const by = ticked.get(k), yes = on(k); return (
        <li key={k}>
          <Checkbox checked={yes} disabled={!can} onChange={(v) => { setNow({ ...now, [k]: v }); save.mutate({ step: k, done: v }); }} label={<span className={cn("font-medium", yes && "text-ink-2")}>{title}</span>} />
          <div className="pl-[26px] text-sm text-ink-2"><p>{help}</p>{here && <p className="mt-0.5 text-ink wrap-anywhere">{here}</p>}{yes && by && <p className="mt-0.5 text-ink-3">{person(by.by)}, {ago(by.at)}</p>}</div>
        </li>); })}</ol>
    </Panel>
  );
}
function Notes({ d, can }: { d: IncidentFull; can: boolean }) {
  const person = usePerson(), [text, setText] = useState(""), add = useAct(() => api.post("/incidents/actions", { ids: [d.id], action: "note", note: text }), { done: "Note added", then: () => setText("") });
  if (!can && !d.notes.length) return null;
  return (
    <Panel title="Findings and notes" about="For whoever looks at this after you">
      {can && <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) add.mutate(); }}><Textarea aria-label="New note" rows={2} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} placeholder="What did you find or decide?" /><div className="mt-2.5 flex justify-end"><Button type="submit" size="sm" busy={add.isPending} disabled={!text.trim()}><StickyNote />Add note</Button></div></form>}
      {d.notes.length > 0 && <ul className={cn("space-y-4", can && "mt-4 border-t pt-4")}>{d.notes.map((x) => <li key={x.id} className="flex gap-3"><Avatar name={person(x.author)} className="size-8" /><div className="min-w-0 flex-1"><p className="text-sm text-ink-2"><span className="font-medium text-ink">{person(x.author)}</span>, {ago(x.at)}</p><p className="whitespace-pre-line wrap-anywhere">{x.body}</p></div></li>)}</ul>}
    </Panel>
  );
}

/* ---- Mitigation ---------------------------------------------------------------------------- */
const ENDED: Record<string, [string, Tone]> = { EXECUTED: ["Done", "good"], FAILED: ["Failed", "bad"], PENDING: ["Pending", "wait"], PROPOSED: ["Pending", "wait"], APPROVED: ["Approved, not done yet", "wait"], RUNNING: ["Being done", "neutral"], IN_PROGRESS: ["Being done", "neutral"], SKIPPED: ["Left out", "neutral"] };
const isDone = (m: Mitigation) => m.status === "EXECUTED" || Boolean(m.by_hand);
/** What stops the attack. The threat detection carries it out, or a person does and says so here. */
export function Mitigations({ d, can }: { d: IncidentFull; can: boolean }) {
  const waive = useCan()("waive"), person = usePerson(), by = useBy(), [ask, setAsk] = useState<{ m: Mitigation; needless: boolean } | null>(null), back = useAct((m: Mitigation) => api.post(`/incidents/${d.id}/steps/${encodeURIComponent(m.id)}`, { done: false }), { done: "Pending again" });
  const auto = d.actions.filter((m) => m.automatic), hand = d.actions.filter((m) => !m.automatic), pending = d.actions.filter((m) => !isDone(m)), manual = pending.every((m) => !m.automatic);
  const Line = (m: Mitigation) => { const [word, tone]: [string, Tone] = m.by_hand ? m.by_hand.not_required ? ["Not required", "neutral"] : ["Done by hand", "good"] : ENDED[m.status] ?? [m.status.toLowerCase().replace(/_/g, " "), "neutral"], ok = isDone(m), Sign = m.automatic ? RobotIcon : UserIcon; return (
    <li key={m.id} className="flex flex-wrap items-start gap-x-4 gap-y-3 px-5 py-4">
      <span aria-hidden className={cn("mt-0.5 grid size-9 shrink-0 place-items-center rounded-full", m.by_hand?.not_required ? "bg-sunken text-ink-3" : ok ? "bg-good-soft text-good-ink" : m.status === "FAILED" ? "bg-bad-soft text-bad-ink" : "bg-sunken text-ink-2")}>{ok && !m.automatic ? <Check className="size-[18px]" /> : m.status === "FAILED" && !ok ? <X className="size-[18px]" /> : <Sign className="size-[18px]" />}</span>
      <div className="min-w-0 flex-1 basis-64">
        <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1"><span className="font-semibold">{m.name}</span>{m.target && <code className="rounded-[5px] bg-sunken px-1.5 text-sm">{m.target}</code>}<Badge tone={tone}>{word}</Badge></p>
        {m.detail && <p className="mt-0.5 text-ink-2">{m.detail}</p>}
        {m.result && <p className={cn("mt-1 text-sm", m.status === "FAILED" ? "text-bad-ink" : "text-ink-2")}>Result: {m.result}</p>}
        {m.by_hand ? <p className={cn("mt-1 text-sm", m.by_hand.not_required ? "text-ink-2" : "text-good-ink")}>{m.by_hand.not_required ? "Marked not required" : "Carried out"} by {person(m.by_hand.by)}, {moment(m.by_hand.at)}: {m.by_hand.note}</p> : m.at && <p className="num mt-1 text-sm text-ink-3">{m.status === "FAILED" ? "Tried" : "Run"} by {by(m.by)}, {moment(m.at)}</p>}
      </div>
      {can && <div className="flex items-center gap-2 max-sm:w-full max-sm:pl-[3.25rem]">{!ok && <>{waive && <Button size="sm" onClick={() => setAsk({ m, needless: true })}>Not required</Button>}<Button size="sm" look="primary" onClick={() => setAsk({ m, needless: false })}><Check />Done by hand</Button></>}{m.by_hand && <IconButton label="Make it pending again" disabled={back.isPending} onClick={() => back.mutate(m)}><Undo2 /></IconButton>}</div>}
    </li>); };
  if (!d.actions.length) return <Panel><Empty title="No mitigations" icon={Info}>Your threat detection proposed nothing for this incident.</Empty></Panel>;
  return (
    <>
      {d.state === "open" && (pending.length > 0
        ? <Note tone="wait" icon={ShieldWarningIcon} className="mb-5"><b className="font-semibold">This incident cannot be resolved yet.</b> {plural(pending.length, manual ? "manual action is" : "action is", manual ? "manual actions are" : "actions are")} pending. {pending.length > 1 ? "Each one" : "It"} has to be carried out, by your threat detection or by hand, or marked not required by an administrator.</Note>
        : <Note tone="good" icon={Check} className="mb-5">Everything is dealt with. The incident can be resolved.</Note>)}
      {auto.length > 0 && <Panel title={<span className="flex items-center gap-2.5">Automated actions<Badge>{auto.length}</Badge></span>} about="Run by your threat detection without waiting for anybody" body="p-0"><ul className="divide-y border-t">{auto.map(Line)}</ul></Panel>}
      {hand.length > 0 && <Panel className={auto.length ? "mt-5" : undefined} title={<span className="flex items-center gap-2.5">Manual actions<Badge tone={hand.every(isDone) ? "good" : "neutral"}>{hand.filter(isDone).length} of {hand.length} dealt with</Badge></span>} about="Your threat detection carries these out once they are approved there. What you do yourself, mark here." body="p-0"><ul className="divide-y border-t">{hand.map(Line)}</ul></Panel>}
      {ask && <Handled id={d.id} {...ask} onClose={() => setAsk(null)} />}
    </>
  );
}

/* ---- Triggered events ---------------------------------------------------------------------- */
const FEW = 5;
export function Events({ d }: { d: IncidentFull }) {
  const n = useNames(), [open, setOpen] = useState<Fired | null>(null), [only, setOnly] = useParam("only"), [all, setAll] = useState(false), rows = only ? d.alerts.filter((a) => a.severity === "critical") : d.alerts, list = all ? rows : rows.slice(0, FEW);
  return (
    <Panel title="Triggered events" about={`${plural(rows.length, "event")}, in the order they happened`} body="p-0" actions={<Segmented label="Which events" value={only || "all"} onChange={(v) => setOnly(v === "all" ? "" : v)} items={[{ key: "all", label: "All" }, { key: "critical", label: "Critical only" }]} />}>
      {!rows.length ? <Empty title="None" className="py-8" /> : <Table label="Triggered events" head={["When", "Event", "Severity", "Account", { label: "Machine", cut: 2 }, { label: "Technique", cut: 1 }]}>
        {list.map((a) => { const [name, Sign] = STAGE[a.stage] ?? STAGE[""], e = a.entities; return <tr key={a.id}><td className="num whitespace-nowrap text-ink-2">{moment(a.first_at)}</td><td><div className="flex items-center gap-3"><Tip text={name}><span className="grid size-9 shrink-0 place-items-center rounded-md bg-sunken text-ink-2"><Sign aria-hidden className="size-[18px]" /></span></Tip><div className="min-w-0"><button type="button" onClick={() => setOpen(a)} className="block max-w-80 truncate text-left font-medium hover:underline">{a.rule_name}</button><p className="truncate text-sm text-ink-2">{name}{a.times > 1 && `, ${plural(a.times, "time")}`}</p></div></div></td><td><Severity value={a.severity} /></td><td><span className="block max-w-44 truncate">{a.actor ?? "–"}</span></td><td><span className="block max-w-44 truncate text-ink-2">{e.from && e.to && e.from !== e.to ? `${e.from} → ${e.to}` : e.to ?? e.from ?? e.target ?? "–"}</span></td><td><Technique a={a} bare /></td></tr>; })}
      </Table>}
      <More all={rows.length} shown={FEW} open={all} onOpen={setAll} />
      {open && <Dialog open side onClose={() => setOpen(null)} face={<PlatformTile name={open.platform} className="size-12" />} title={open.rule_name} about={d.title}><Detail a={open} accounts={d.accounts} names={n.platform} /></Dialog>}
    </Panel>
  );
}

/* ---- Alerts raised ------------------------------------------------------------------------- */
const TOLD: Record<string, [string, Tone]> = { COMPLETED: ["Completed", "good"], DONE: ["Completed", "good"], SENT: ["Sent", "good"], DELIVERED: ["Sent", "good"], SUCCESS: ["Completed", "good"], IN_PROGRESS: ["In progress", "wait"], RUNNING: ["In progress", "wait"], PENDING: ["Pending", "wait"], FAILED: ["Failed", "bad"], ERROR: ["Failed", "bad"] };
export const raised = (d: IncidentFull) => d.events.filter((e) => !ANSWER.test(e.kind ?? "")).sort((a, b) => (a.at ?? "9").localeCompare(b.at ?? "9"));
/** Whom the threat detection told, and how far that is. */
export function Raised({ d }: { d: IncidentFull }) {
  const by = useBy(), [all, setAll] = useState(false), rows = raised(d), list = all ? rows : rows.slice(0, FEW), states = rows.some((r) => r.status);
  return (
    <Panel title="SOC notification status" about={plural(rows.length, "notification")} body="p-0">
      {!rows.length ? <Empty title="No notifications" icon={Info} className="py-8">Your threat detection wrote down nobody it told about this incident.</Empty> : <Table label="Notifications" head={["Notification", { label: "From", cut: 1 }, "Timeline", ...(states ? ["Status"] : [])]}>
        {list.map((r) => { const [word, tone]: [string, Tone] = TOLD[r.status ?? ""] ?? [(r.status ?? "").toLowerCase().replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()), "neutral"]; return <tr key={r.id}><td><span className="block font-medium wrap-anywhere">{r.text}</span></td><td className="text-ink-2">{by(r.by).replace(/^your/, "Your")}</td><td className="num whitespace-nowrap text-ink-2">{moment(r.at)}</td>{states && <td>{r.status ? <Badge tone={tone}>{word}</Badge> : "–"}</td>}</tr>; })}
      </Table>}
      <More all={rows.length} shown={FEW} open={all} onOpen={setAll} />
    </Panel>
  );
}
export const CriticalPill = ({ n }: { n: number }) => <span className="inline-flex items-center gap-1.5 rounded-full border border-wait/60 bg-wait-soft px-2.5 py-0.5 text-sm font-medium text-wait-ink"><LightningIcon aria-hidden weight="fill" className="size-3.5" />{n} critical {n === 1 ? "activity" : "activities"}</span>;
