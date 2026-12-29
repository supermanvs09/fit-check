"use client";
import { ArrowsLeftRightIcon, BellRingingIcon, CheckCircleIcon, ClockCounterClockwiseIcon, NoteIcon, PathIcon, RobotIcon, ShieldCheckIcon, UserIcon, WarningCircleIcon, type Icon } from "@phosphor-icons/react";
import { Binoculars, Check, Info, StickyNote, Undo2, UserPlus, X } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { ago, dateTime, plural, time } from "@/lib/format";
import { useAct, useCan, useGet, useNames, useParam } from "@/lib/hooks";
import type { Fired, IncidentFull, Mitigation } from "@/lib/types";
import { PlatformTile } from "@/components/brand";
import { Assigned, Detail, lasted, Moves, Priority, STAGE, Technique } from "@/components/incident";
import { Blast } from "@/components/blast";
import { Story, Told } from "@/components/story";
import { Assign, ByHand, Resolve } from "@/components/incident-acts";
import { Severity, usePerson, Who } from "@/components/labels";
import { Avatar, Badge, Button, Dialog, Empty, IconButton, LinkButton, Load, Note, Page, Panel, Ring, Segmented, Table, Tabs, Textarea, Tile, Tip } from "@/components/ui";

export default function IncidentPage() {
  const { id } = useParams<{ id: string }>(), router = useRouter(), q = useGet<IncidentFull>(`/incidents/${id}`, undefined, { keep: false }), into = q.data?.state === "merged" ? q.data.merged_into : null;
  // One that went into another is not a page of its own any more.
  useEffect(() => { if (into) router.replace(`/incidents/${into}`); }, [into, router]);
  return <Load q={q} page>{(d) => (d.state === "merged" ? <Page title={d.id} back={{ href: "/incidents", label: "Incidents" }}><Panel><Empty title="Part of another incident">{d.merged_into ? <Link href={`/incidents/${d.merged_into}`} className="underline">Open {d.merged_into}</Link> : "Your threat detection put it together with another one."}</Empty></Panel></Page> : <View d={d} />)}</Load>;
}
/** What fired. The single logs behind it only where there is nothing else. */
const chain = (d: IncidentFull) => { const real = d.alerts.filter((a) => !a.step); return real.length ? real : d.alerts; };
function View({ d }: { d: IncidentFull }) {
  const can = useCan()("write"), n = useNames(), person = usePerson(), [tab, setTab] = useParam("tab", "story"), [ask, setAsk] = useState<"" | "assign" | "resolve">(""), steps = chain(d);
  const open = d.state === "open", done = d.actions.length - d.left, platforms = [...new Set(d.alerts.map((a) => a.platform))], known = d.accounts.find((a) => a.record)?.record, worst = steps.filter((s) => s.severity === "critical").length, moves = d.hops.filter((h) => h.source !== h.target).length;
  const Fact = (label: string, value: React.ReactNode, note?: React.ReactNode) => <div key={label} className="min-w-0"><dt className="truncate text-sm text-ink-2">{label}</dt><dd><span className="figure block truncate text-lg">{value}</span>{note && <span className="block truncate text-sm text-ink-3">{note}</span>}</dd></div>;
  return (
    <Page wide back={{ href: "/incidents", label: "Incidents" }} face={<PlatformTile name={platforms[0] ?? "incident"} className="size-12" />} title={d.title}
      about={<span className="flex flex-wrap items-center gap-x-3 gap-y-1.5"><Priority value={d.priority} /><span className="num">{d.id}</span>{open ? <Badge tone="bad">Open</Badge> : <Badge tone="good"><Check aria-hidden />Resolved {ago(d.resolved_at)} by {person(d.resolved_by)}</Badge>}<span>{platforms.map(n.platform).join(", ")}</span><span className="inline-flex items-center gap-2">Assigned to <Assigned to={d.assigned} /></span></span>}
      actions={can && <>{open && <Button onClick={() => setAsk("assign")}><UserPlus />{d.assigned ? "Assign again" : "Assign"}</Button>}{known && <LinkButton href={`/investigations?new=${known.id}`}><Binoculars />Investigate</LinkButton>}{open && <Tip text={d.left ? `${plural(d.left, "mitigation is", "mitigations are")} still open. Carry them out first, or say that they were done by hand.` : "Everything is done"}><span><Button look="primary" disabled={d.left > 0} onClick={() => setAsk("resolve")}><Check />Resolve</Button></span></Tip>}</>}>
      <section aria-label="What happened" className="panel mb-5 grid items-center gap-x-10 gap-y-5 rounded-lg border bg-surface px-5 py-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
        {d.summary ? <p className="max-w-[70ch] text-pretty">{d.summary}</p> : <Told d={d} />}
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-[1.25fr_0.8fr_1.2fr_1.15fr_1fr]">
          {Fact("Went on for", lasted(d.first_at, d.last_at), dateTime(d.first_at))}{Fact("Steps", d.story.length || steps.length, worst ? `${worst} critical` : "None critical")}{Fact("Accounts", d.accounts.length, d.accounts[0] && `${d.accounts[0].name}${d.accounts.length > 1 ? ` +${d.accounts.length - 1}` : ""}`)}{Fact("Machines", new Set(d.hops.flatMap((h) => [h.source, h.target])).size, moves ? plural(moves, "move") : "No moves seen")}
          {Fact("Mitigations", <span className="inline-flex items-center gap-2.5">{done} of {d.actions.length}{d.actions.length > 0 && <Ring value={(done / d.actions.length) * 100} color={d.left ? "var(--progress)" : "var(--good)"} className="size-5" />}</span>, d.left ? `${d.left} to do` : d.actions.length ? "Everything is done" : "None were proposed")}
        </dl>
      </section>
      <Tabs label="Parts of the incident" value={tab} onChange={setTab} className="mb-4" items={[{ key: "story", label: "Attack story" }, { key: "events", label: "Triggered events", count: d.alerts.length }, { key: "mitigations", label: "Mitigations", count: d.actions.length, wait: d.left > 0 }, { key: "blast", label: "Blast radius" }, { key: "moves", label: "Lateral movement", count: moves }, { key: "activity", label: "Activity", count: d.events.length + d.notes.length }]} />
      {tab === "story" && (d.story.length ? <Story d={d} /> : <Panel><Empty title="No events yet" icon={Info}>Your threat detection wrote no single events for this incident.</Empty></Panel>)}
      {tab === "events" && <Events d={d} />}
      {tab === "mitigations" && <Mitigations d={d} can={can && open} />}
      {tab === "blast" && <Blast d={d} />}
      {tab === "moves" && (moves ? <Moves hops={d.hops} /> : <Panel><Empty title="Stayed where it started" icon={Info}>Nothing shows that the attack went from one machine to another.</Empty></Panel>)}
      {tab === "activity" && <Activity d={d} can={can} />}
      {d.related.length > 0 && <Panel className="mt-5" title="May belong together" about="Other incidents that share something with this one" body="p-0"><ul className="divide-y">{d.related.map((r) => <li key={r.id} className="pick flex flex-wrap items-center gap-x-3.5 gap-y-1 px-5 py-3.5"><Priority value={r.priority} /><span className="min-w-0 flex-1 basis-60"><Link href={`/incidents/${r.id}`} className="block truncate font-medium hover:underline">{r.title}</Link><span className="block truncate text-sm text-ink-2"><span className="num">{r.id}</span>{r.reason && `, ${r.reason[0].toLowerCase()}${r.reason.slice(1)}`}</span></span><Badge tone={r.state === "open" ? "bad" : "good"}>{r.state === "open" ? "Open" : "Resolved"}</Badge></li>)}</ul></Panel>}
      {ask === "assign" && <Assign ids={[d.id]} now={d.assigned?.to} onClose={() => setAsk("")} />}{ask === "resolve" && <Resolve id={d.id} onClose={() => setAsk("")} />}
    </Page>
  );
}

function Events({ d }: { d: IncidentFull }) {
  const n = useNames(), [open, setOpen] = useState<Fired | null>(null), [only, setOnly] = useParam("only"), rows = only ? d.alerts.filter((a) => a.severity === "critical") : d.alerts;
  return (
    <Panel title={plural(rows.length, "event")} about="In the order they happened" body="p-0" actions={<Segmented label="Which events" value={only || "all"} onChange={(v) => setOnly(v === "all" ? "" : v)} items={[{ key: "all", label: "All" }, { key: "critical", label: "Critical only" }]} />}>
      {!rows.length ? <Empty title="None" className="py-8" /> : <Table label="Triggered events" head={["Event", "Severity", "Account", { label: "Machine", cut: 2 }, { label: "Technique", cut: 1 }, "Time"]}>
        {rows.map((a) => { const [name, Sign] = STAGE[a.stage] ?? STAGE[""], e = a.entities; return <tr key={a.id}><td><div className="flex items-center gap-3"><Tip text={name}><span className="grid size-9 shrink-0 place-items-center rounded-md bg-sunken text-ink-2"><Sign aria-hidden className="size-[18px]" /></span></Tip><div className="min-w-0"><button type="button" onClick={() => setOpen(a)} className="block max-w-80 truncate text-left font-medium hover:underline">{a.rule_name}</button><p className="truncate text-sm text-ink-2">{name}{a.times > 1 && `, ${plural(a.times, "time")}`}</p></div></div></td><td><Severity value={a.severity} /></td><td><span className="block max-w-44 truncate">{a.actor ?? "–"}</span></td><td><span className="block max-w-44 truncate text-ink-2">{e.from && e.to && e.from !== e.to ? `${e.from} → ${e.to}` : e.to ?? e.from ?? e.target ?? "–"}</span></td><td><Technique a={a} bare /></td><td className="num whitespace-nowrap text-ink-2">{dateTime(a.first_at)}</td></tr>; })}
      </Table>}
      {open && <Dialog open side onClose={() => setOpen(null)} face={<PlatformTile name={open.platform} className="size-12" />} title={open.rule_name} about={d.title}><Detail a={open} accounts={d.accounts} names={n.platform} /></Dialog>}
    </Panel>
  );
}

const ENDED: Record<string, [string, "good" | "bad" | "wait" | "neutral"]> = { EXECUTED: ["Done", "good"], FAILED: ["Failed", "bad"], PENDING: ["To do", "wait"], PROPOSED: ["To do", "wait"], APPROVED: ["Approved, not done yet", "wait"], RUNNING: ["Being done", "neutral"], IN_PROGRESS: ["Being done", "neutral"], SKIPPED: ["Left out", "neutral"] };
/** What stops the attack. The threat detection carries it out, or a person does and says so here. */
function Mitigations({ d, can }: { d: IncidentFull; can: boolean }) {
  const person = usePerson(), [hand, setHand] = useState<Mitigation | null>(null), back = useAct((m: Mitigation) => api.post(`/incidents/${d.id}/steps/${encodeURIComponent(m.id)}`, { done: false }), { done: "Open again" }), isDone = (m: Mitigation) => m.status === "EXECUTED" || Boolean(m.by_hand), todo = d.actions.filter((m) => !isDone(m)), done = d.actions.filter(isDone);
  const by = (v: string | null) => (!v ? "" : v === "engine" ? "your threat detection" : person(v));
  const Line = (m: Mitigation) => { const [word, tone] = ENDED[m.status] ?? [m.status.toLowerCase().replace(/_/g, " "), "neutral" as const]; return (
    <li key={m.id} className="pick flex flex-wrap items-start gap-x-4 gap-y-3 px-5 py-4">
      <span aria-hidden className={cn("mt-0.5 grid size-9 shrink-0 place-items-center rounded-full", isDone(m) ? "bg-good-soft text-good-ink" : m.status === "FAILED" ? "bg-bad-soft text-bad-ink" : "bg-sunken text-ink-2")}>{isDone(m) ? <Check className="size-[18px]" /> : m.status === "FAILED" ? <X className="size-[18px]" /> : m.automatic ? <RobotIcon className="size-[18px]" /> : <UserIcon className="size-[18px]" />}</span>
      <div className="min-w-0 flex-1 basis-64">
        <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1"><span className="font-medium">{m.name}</span>{m.target && <code className="rounded-[5px] bg-sunken px-1.5 text-sm">{m.target}</code>}</p>
        {m.detail && <p className="text-sm text-ink-2">{m.detail}</p>}
        {m.result && <p className={cn("mt-1 text-sm", m.status === "FAILED" ? "text-bad-ink" : "text-ink-2")}>{m.result}</p>}
        {m.by_hand ? <p className="mt-1.5 text-sm text-ink-2">Done by hand by {person(m.by_hand.by)}, {ago(m.by_hand.at)}: {m.by_hand.note}</p> : m.at && <p className="mt-1 text-sm text-ink-3">{m.status === "FAILED" ? "Tried" : "Done"} by {by(m.by) || "your threat detection"}, {dateTime(m.at)}</p>}
      </div>
      <div className="flex items-center gap-2.5 max-sm:w-full max-sm:pl-[3.25rem]">{m.by_hand ? <Badge tone="good">Done by hand</Badge> : <Badge tone={tone}>{word}</Badge>}{can && !isDone(m) && <Button size="sm" onClick={() => setHand(m)}><Check />Done by hand</Button>}{can && m.by_hand && <IconButton label="It is not done" disabled={back.isPending} onClick={() => back.mutate(m)}><Undo2 /></IconButton>}</div>
    </li>); };
  if (!d.actions.length) return <Panel><Empty title="No mitigations" icon={Info}>Your threat detection proposed nothing for this incident.</Empty></Panel>;
  return (
    <>
      {todo.length > 0 && <Panel title={`${todo.length} to do`} about="Your threat detection carries these out once they are approved there. What you do yourself, mark here." body="p-0"><ul className="divide-y">{todo.map(Line)}</ul></Panel>}
      {!todo.length && <Note tone="good" icon={Check} className="mb-4">Everything is done. The incident can be resolved.</Note>}
      {done.length > 0 && <Panel className={todo.length ? "mt-5" : undefined} title={`${done.length} done`} body="p-0"><ul className="divide-y">{done.map(Line)}</ul></Panel>}
      {hand && <ByHand id={d.id} m={hand} onClose={() => setHand(null)} />}
    </>
  );
}

const DID: [RegExp, Icon, number][] = [[/note/i, NoteIcon, 232], [/fail/i, WarningCircleIcon, 25], [/auto/i, RobotIcon, 220], [/mitig/i, ShieldCheckIcon, 160], [/merge|relat|correl/i, ArrowsLeftRightIcon, 262], [/creat|open/i, BellRingingIcon, 25], [/resol|clos/i, CheckCircleIcon, 160], [/lateral|move/i, PathIcon, 62]];
function Activity({ d, can }: { d: IncidentFull; can: boolean }) {
  const person = usePerson(), [text, setText] = useState(""), add = useAct(() => api.post("/incidents/actions", { ids: [d.id], action: "note", note: text }), { done: "Note added", then: () => setText("") });
  const rows = [...d.events.map((e) => ({ ...e, note: false })), ...d.notes.map((x) => ({ id: x.id, kind: "NOTE", text: x.body, at: x.at, by: x.author, note: true }))].sort((x, y) => (y.at ?? "").localeCompare(x.at ?? "")), day = (v: string | null) => (v ? new Date(v).toDateString() : "");
  return (
    <Panel title="Activity" about="What your threat detection did and what people noted, the latest first">
      {can && <form className="mb-6 flex items-start gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) add.mutate(); }}><Textarea aria-label="New note" rows={2} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} placeholder="What did you find or decide?" /><Button type="submit" look="primary" busy={add.isPending} disabled={!text.trim()}><StickyNote />Add</Button></form>}
      {!rows.length ? <Empty title="Nothing yet" className="py-6" /> : <ol>{rows.map((r, i) => { const [, sign, hue] = DID.find(([re]) => re.test(`${r.kind} ${r.note ? "" : r.text}`)) ?? [null, ClockCounterClockwiseIcon, 232] as const; return (
        <li key={r.id}>{(i === 0 || day(rows[i - 1].at) !== day(r.at)) && <p className={cn("mb-3 text-sm font-medium text-ink-2", i > 0 && "mt-5")}>{r.at ? new Date(r.at).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }) : "No date"}</p>}
          <div className="relative flex gap-3.5 pb-5"><span aria-hidden className={cn("absolute bottom-0 left-[17px] top-10 w-px bg-line", i === rows.length - 1 && "hidden")} />{r.note ? <Avatar name={person(r.by)} className="size-9" /> : <Tile icon={sign} hue={hue} />}<div className="min-w-0 flex-1 pt-0.5"><p className="whitespace-pre-line wrap-anywhere">{r.text}</p><p className="text-sm text-ink-3">{time(r.at)}{r.by && <>, {r.by === "engine" ? "your threat detection" : <Who value={r.by} bare />}</>}</p></div></div>
        </li>); })}</ol>}
    </Panel>
  );
}
