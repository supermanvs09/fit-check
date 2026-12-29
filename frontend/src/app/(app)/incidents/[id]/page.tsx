"use client";
import { ArrowsLeftRightIcon, BellRingingIcon, CheckCircleIcon, ClockCounterClockwiseIcon, GraphIcon, NoteIcon, PathIcon, RobotIcon, ShieldCheckIcon, UserIcon, WarningCircleIcon, type Icon } from "@phosphor-icons/react";
import { Binoculars, Check, Info, StickyNote, Undo2, UserPlus, X } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { ago, dateTime, plural, time } from "@/lib/format";
import { useAct, useCan, useGet, useNames, useParam } from "@/lib/hooks";
import type { Fired, Graph, GraphEdge, GraphNode, IncidentFull, Mitigation } from "@/lib/types";
import { PlatformTile } from "@/components/brand";
import { Assigned, Detail, lasted, Moves, Priority, ranks, Reached, STAGE, Story, Technique } from "@/components/incident";
import { Assign, ByHand, Resolve } from "@/components/incident-acts";
import { Severity, usePerson, Who } from "@/components/labels";
import { RecordDrawer } from "@/components/peek";
import { RELATION } from "@/components/record";
import { Avatar, Badge, Button, Dialog, Empty, IconButton, LinkButton, Load, Note, Page, Panel, Ring, Segmented, Skeleton, Table, Tabs, Textarea, Tile, Tip } from "@/components/ui";

const Canvas = dynamic(() => import("@/components/graph").then((m) => m.Canvas), { ssr: false, loading: () => <Skeleton className="size-full rounded-none" /> });

export default function IncidentPage() {
  const { id } = useParams<{ id: string }>(), router = useRouter(), q = useGet<IncidentFull>(`/incidents/${id}`, undefined, { keep: false }), into = q.data?.state === "merged" ? q.data.merged_into : null;
  // One that went into another is not a page of its own any more.
  useEffect(() => { if (into) router.replace(`/incidents/${into}`); }, [into, router]);
  return <Load q={q} page>{(d) => (d.state === "merged" ? <Page title={d.id} back={{ href: "/incidents", label: "Incidents" }}><Panel><Empty title="Part of another incident">{d.merged_into ? <Link href={`/incidents/${d.merged_into}`} className="underline">Open {d.merged_into}</Link> : "Your threat detection put it together with another one."}</Empty></Panel></Page> : <View d={d} />)}</Load>;
}
/** What fired. The single logs behind it only where there is nothing else. */
const chain = (d: IncidentFull) => { const real = d.alerts.filter((a) => !a.step); return real.length ? real : d.alerts; };
function View({ d }: { d: IncidentFull }) {
  const can = useCan()("write"), n = useNames(), person = usePerson(), [tab, setTab] = useParam("tab", "story"), [ask, setAsk] = useState<"" | "assign" | "resolve">(""), steps = chain(d), [at, setAt] = useState(() => Math.max(0, steps.findIndex((s) => s.severity === "critical")));
  const open = d.state === "open", done = d.actions.length - d.left, platforms = [...new Set(d.alerts.map((a) => a.platform))], known = d.accounts.find((a) => a.record)?.record, worst = steps.filter((s) => s.severity === "critical").length, moves = d.hops.filter((h) => h.source !== h.target).length;
  const Fact = (label: string, value: React.ReactNode, note?: React.ReactNode) => <div key={label} className="min-w-0"><dt className="truncate text-sm text-ink-2">{label}</dt><dd><span className="figure block truncate text-lg">{value}</span>{note && <span className="block truncate text-sm text-ink-3">{note}</span>}</dd></div>;
  return (
    <Page wide back={{ href: "/incidents", label: "Incidents" }} face={<PlatformTile name={platforms[0] ?? "incident"} className="size-12" />} title={d.title}
      about={<span className="flex flex-wrap items-center gap-x-3 gap-y-1.5"><Priority value={d.priority} /><span className="num">{d.id}</span>{open ? <Badge tone="bad">Open</Badge> : <Badge tone="good"><Check aria-hidden />Resolved {ago(d.resolved_at)} by {person(d.resolved_by)}</Badge>}<span>{platforms.map(n.platform).join(", ")}</span><span className="inline-flex items-center gap-2">Assigned to <Assigned to={d.assigned} /></span></span>}
      actions={can && <>{open && <Button onClick={() => setAsk("assign")}><UserPlus />{d.assigned ? "Assign again" : "Assign"}</Button>}{known && <LinkButton href={`/investigations?new=${known.id}`}><Binoculars />Investigate</LinkButton>}{open && <Tip text={d.left ? `${plural(d.left, "mitigation is", "mitigations are")} still open. Carry them out first, or say that they were done by hand.` : "Everything is done"}><span><Button look="primary" disabled={d.left > 0} onClick={() => setAsk("resolve")}><Check />Resolve</Button></span></Tip>}</>}>
      <section aria-label="What happened" className="panel mb-5 grid items-center gap-x-10 gap-y-5 rounded-lg border bg-surface px-5 py-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
        {d.summary ? <p className="max-w-[70ch] text-pretty">{d.summary}</p> : <Reached stages={d.stages} />}
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-[1.25fr_0.8fr_1.2fr_1.15fr_1fr]">
          {Fact("Went on for", lasted(d.first_at, d.last_at), dateTime(d.first_at))}{Fact("Steps", steps.length, worst ? `${worst} critical` : "None critical")}{Fact("Accounts", d.accounts.length, d.accounts[0] && `${d.accounts[0].name}${d.accounts.length > 1 ? ` +${d.accounts.length - 1}` : ""}`)}{Fact("Machines", new Set(d.hops.flatMap((h) => [h.source, h.target])).size, moves ? plural(moves, "move") : "No moves seen")}
          {Fact("Mitigations", <span className="inline-flex items-center gap-2.5">{done} of {d.actions.length}{d.actions.length > 0 && <Ring value={(done / d.actions.length) * 100} color={d.left ? "var(--progress)" : "var(--good)"} className="size-5" />}</span>, d.left ? `${d.left} to do` : d.actions.length ? "Everything is done" : "None were proposed")}
        </dl>
      </section>
      <Tabs label="Parts of the incident" value={tab} onChange={setTab} className="mb-4" items={[{ key: "story", label: "Attack story" }, { key: "events", label: "Triggered events", count: d.alerts.length }, { key: "mitigations", label: "Mitigations", count: d.actions.length, wait: d.left > 0 }, { key: "blast", label: "Blast radius" }, { key: "moves", label: "Lateral movement", count: moves }, { key: "activity", label: "Activity", count: d.events.length + d.notes.length }]} />
      {tab === "story" && (steps.length ? <Story steps={steps} at={Math.min(at, steps.length - 1)} onAt={setAt} accounts={d.accounts} /> : <Panel><Empty title="No events yet" icon={Info}>Your threat detection wrote no single events for this incident.</Empty></Panel>)}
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

/** One map of the incident: its accounts, what they did, and, from the maps of the accounts, what else lies behind them. */
function spread(d: IncidentFull, behind: (Graph | undefined)[]) {
  const nodes = new Map<string, GraphNode>(), edges = new Map<string, GraphEdge>(), touched = new Set<string>();
  const node = (id: string, name: string, type: string, platform: string) => { if (!nodes.has(id)) nodes.set(id, { id, name, native_type: type, platform, type, kind: type, score: null, band: null, identity_class: null, depth: 0, more: 0 }); touched.add(id); };
  const edge = (from: string, to: string, relation: string, attributes: Record<string, unknown> | null, at: string | null = null) => { const k = `${from}|${to}|${relation}`; if (from !== to && !edges.has(k)) edges.set(k, { from, to, relation, sessions: 0, last_used_at: at, attributes }); };
  node("incident", d.id, "incident", d.alerts[0]?.platform ?? "incident");
  const idOf = (name: string) => d.accounts.find((x) => x.name === name)?.record?.id ?? `account:${name.toLowerCase()}`;
  for (const x of d.accounts) { const id = idOf(x.name); node(id, x.name, x.record?.type ?? (x.kind === "ip" ? "address" : "account"), x.record?.platform ?? x.platform); edge("incident", id, "involved", { hot: true }); }
  for (const x of d.alerts) {
    if (!x.actor) continue;
    const from = idOf(x.actor), s = x.entities;
    if (s.to) { node(`host:${s.to}`, s.to, "computer", x.platform); edge(from, `host:${s.to}`, "went_to", { hot: true }, x.last_at); }
    if (s.target) { node(`target:${s.target}`, s.target, "resource", x.platform); edge(from, `target:${s.target}`, "acted_on", { hot: true }, x.last_at); }
    if (s.user && s.user !== x.actor) { const id = idOf(s.user); node(id, s.user, "account", x.platform); edge(from, id, "acted_on", { hot: true }, x.last_at); }
  }
  const hit = new Set(touched), rank = ranks([...edges.values()].filter((x) => x.from !== "incident").map((x) => ({ source: x.from, target: x.to })));
  // The accounts it began with stand next to the incident, the others behind the ones that led to them.
  for (const [k, r] of rank) rank.set(k, r + 1);
  for (const k of touched) { if (!rank.has(k)) rank.set(k, 1); if (rank.get(k)! > 1) edges.delete(`incident|${k}|involved`); }
  rank.set("incident", 0);
  for (const r of behind) for (const m of r?.edges ?? []) {
    // Only what lies behind the account: who could use it is another question.
    const out = r!.nodes.find((x) => x.id === m.to), src = r!.nodes.find((x) => x.id === m.from);
    if (!out || !src || out.depth <= src.depth) continue;
    if (!nodes.has(src.id)) nodes.set(src.id, src); if (!nodes.has(out.id)) nodes.set(out.id, out);
    edge(m.from, m.to, m.relation, m.attributes, m.last_used_at);
  }
  const more = [...nodes.values()].filter((x) => !hit.has(x.id));
  const full: Graph = { nodes: [...nodes.values()], edges: [...edges.values()], limited: false, focus: "incident" };
  return { hit, more, rank, full, touched: { ...full, nodes: full.nodes.filter((x) => hit.has(x.id)), edges: full.edges.filter((x) => hit.has(x.from) && hit.has(x.to)) }, limited: behind.some((x) => x?.limited) };
}
/** What was touched, and what the accounts that are known here could reach beside it. */
function Blast({ d }: { d: IncidentFull }) {
  const known = d.accounts.filter((a) => a.record).slice(0, 4), ask = (i: number) => (known[i] ? "/graph" : null), of = (i: number) => ({ focus: known[i]?.record?.id, depth: 2 });
  const qs = [useGet<Graph>(ask(0), of(0)), useGet<Graph>(ask(1), of(1)), useGet<Graph>(ask(2), of(2)), useGet<Graph>(ask(3), of(3))], n = useNames(), [picked, setPicked] = useState(""), [look, setLook] = useState(""), [all, setAll] = useParam("reach", "touched");
  const ready = qs.every((q, i) => !known[i] || q.data || q.error);
  const [a, b, c, e] = qs.map((q) => q.data);
  const g = useMemo(() => spread(d, [a, b, c, e]), [d, a, b, c, e]);
  const wide = all === "all", shown = wide ? g.full : g.touched, p = shown.nodes.find((x) => x.id === picked), name = (id: string) => shown.nodes.find((x) => x.id === id)?.name ?? "", unknown = d.accounts.filter((x) => !x.record && x.kind !== "ip");
  if (!ready) return <Skeleton className="h-[30rem]" />;
  return (
    <section aria-label="Blast radius" className="panel overflow-hidden rounded-lg border bg-surface">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b px-5 py-3.5"><div className="min-w-0 flex-1 basis-64"><h2 className="text-md">What was touched, and what lies behind it</h2><p className="text-sm text-ink-2">{plural(g.hit.size - 1, "thing")} touched in this incident{g.more.length > 0 && `, ${plural(g.more.length, "more")} within reach`.replace("mores", "more")}</p></div>{g.more.length > 0 && <Segmented label="How much to show" value={all} onChange={setAll} items={[{ key: "touched", label: "Touched" }, { key: "all", label: "And within reach" }]} />}</header>
      <div className="relative max-h-[72vh] min-h-[23rem] bg-canvas" style={{ height: 150 + 78 * Math.max(...[...shown.nodes.reduce((m, x) => m.set(g.rank.get(x.id) ?? 9, (m.get(g.rank.get(x.id) ?? 9) ?? 0) + 1), new Map<number, number>()).values()].map((v) => Math.min(v, 12))) }}>
        <Canvas key={all} g={shown} rank={g.rank} picked={picked} onPick={setPicked} />
        {p && p.id !== "incident" && (
          <section aria-label={p.name} className="pop-in absolute inset-x-3 bottom-3 max-h-[55%] overflow-y-auto rounded-lg border bg-surface p-4 shadow-lg sm:inset-x-auto sm:bottom-auto sm:right-3 sm:top-3 sm:max-h-[calc(100%-1.5rem)] sm:w-80">
            <div className="flex items-start gap-3"><PlatformTile name={p.platform} type={p.native_type} /><div className="min-w-0 flex-1"><p className="break-words font-medium">{p.name}</p><p className="text-sm text-ink-2">{n.type(p.native_type)}</p></div><IconButton label="Close" onClick={() => setPicked("")} className="-mr-1.5 -mt-1.5"><X /></IconButton></div>
            <p className="mt-3">{g.hit.has(p.id) ? <Badge tone="bad">Touched in this incident</Badge> : <Badge tone="wait">Within reach</Badge>}</p>
            <ul className="mt-3 space-y-2 text-sm">{shown.edges.filter((x) => x.from === p.id || x.to === p.id).filter((x) => x.relation !== "involved").slice(0, 12).map((x, i) => { const out = x.from === p.id; return <li key={i}><span className="text-ink-2">{RELATION[x.relation]?.[out ? 0 : 1]}</span> <button type="button" onClick={() => setPicked(out ? x.to : x.from)} className="break-all font-medium hover:underline">{name(out ? x.to : x.from)}</button></li>; })}</ul>
            {!p.id.includes(":") && <div className="mt-4 flex flex-wrap gap-2"><Button size="sm" onClick={() => setLook(p.id)}>Quick look</Button><LinkButton size="sm" href={`/graph?focus=${p.id}`}><GraphIcon />Access graph</LinkButton></div>}
          </section>)}
      </div>
      <footer className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t px-5 py-3 text-sm text-ink-2"><span className="inline-flex items-center gap-2"><span aria-hidden className="h-0.5 w-5 bg-bad" />Happened in this incident</span><span className="inline-flex items-center gap-2"><span aria-hidden className="h-px w-5 bg-line-strong" />Would be possible</span>{unknown.length > 0 && <span className="min-w-0 basis-full sm:ml-auto sm:basis-auto">{unknown.map((x) => x.name).join(", ")}: not in your inventory, so what {unknown.length > 1 ? "they" : "it"} could reach is not known</span>}</footer>
      {look && <RecordDrawer id={look} name={name(look)} onClose={() => setLook("")} />}
    </section>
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
