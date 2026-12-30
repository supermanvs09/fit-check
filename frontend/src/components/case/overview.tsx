"use client";
import { ArrowRightIcon, ArrowsClockwiseIcon, FingerprintIcon, GlobeSimpleIcon, KeyIcon, PlayIcon, ShieldCheckIcon, SirenIcon, UploadSimpleIcon, WarningDiamondIcon } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Info } from "lucide-react";
import { useMemo, useState } from "react";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { ago, int, plural } from "@/lib/format";
import { Bars, Split } from "../charts";
import { Lanes, Strip, type Lane, type Tie } from "../lanes";
import { Severity } from "../labels";
import { Badge, Button, Note, Panel, Problem, Rows, Segmented, Skeleton, Table, Tabs, Tip, type Row } from "../ui";
import { level } from "./findings";
import { ActorMark, between, Fact, grave, lasted, LEVELS, RANK, service, sevColor, share, short, useCase, useCaseGet, utc, utcDate, utcDay, utcFull, Value, VERDICTS, worse, type Actor, type Analysis, type Finding, type Summary, type Values } from "./kit";
import { Progress, saved } from "./job";
import { Timeline } from "./timeline";

export function Overview({ a, s }: { a: Analysis; s: Summary }) {
  const { job, go } = useCase(), fq = useCaseGet<{ findings: Finding[] }>("/findings", { status: "open" }), iq = useCaseGet<{ identities: Actor[]; total: number }>("/identities");
  const all = fq.data?.findings, findings = useMemo(() => all?.filter((f) => f.severity !== "info"), [all]), actors = iq.data?.identities, x = useAttack(a, findings, actors), error = (!all && fq.error) || (!actors && iq.error);
  return (
    <div className="space-y-5">
      <Fresh a={a} />
      {job?.state === "running" && <Progress job={job} a={a} />}
      {error ? <Problem error={error} retry={() => { void fq.refetch(); void iq.refetch(); }} className="mx-0" /> : !findings || !actors ? <><Skeleton className="h-52 w-full rounded-lg" /><Skeleton className="h-80 w-full rounded-lg" /></> : (
        <>
          <Verdict a={a} x={x} findings={findings} people={iq.data!.total} />
          {x.active ? <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_25rem]"><Timeline a={a} s={s} findings={findings} /><Respond findings={findings} /></div> : <Timeline a={a} s={s} findings={findings} />}
          {x.active && <Blast x={x} stories={a.stories} />}
          <div className="grid gap-5 lg:grid-cols-3">
            <Panel title="Findings by severity"><Big n={all!.length} of="open" /><Split label="Findings by severity" parts={LEVELS.map((l) => ({ key: l, label: l === "info" ? "Notes" : level(l), value: all!.filter((f) => f.severity === l).length, color: sevColor(l) })).filter((p) => p.value)} />{all!.length > 0 && <Button size="sm" className="mt-5" onClick={() => go("findings")}>Open them<ArrowRightIcon /></Button>}</Panel>
            <Panel title="Who is in the logs"><Big n={iq.data!.total} of="identities" /><Split label="Identities" parts={[{ key: "n", label: "Machines", value: actors.filter((i) => i.nature !== "human").length, color: "var(--series-1)" }, { key: "h", label: "People", value: actors.filter((i) => i.nature === "human").length, color: "var(--series-3)" }]} /><Button size="sm" className="mt-5" onClick={() => go("identities")}>{int(actors.filter((i) => i.findings > 0).length)} with findings<ArrowRightIcon /></Button></Panel>
            <Refused s={s} />
          </div>
          <div className="grid items-start gap-5 xl:grid-cols-2"><Coverage a={a} s={s} /><Busiest a={a} s={s} x={x} /></div>
        </>
      )}
    </div>
  );
}

const Big = ({ n, of }: { n: number; of: string }) => <p className="mb-4 flex items-baseline gap-2"><span className="figure text-2xl">{int(n)}</span><span className="text-ink-2">{of}</span></p>;
/** When this was found out, and what has happened since that it does not know. */
function Fresh({ a }: { a: Analysis }) {
  const { job, go, run, can, again, starting } = useCase(), n = a.pending_uploads, late = n > 0 ? `${plural(n, "file")} ${n === 1 ? "waits" : "wait"} to be read.` : a.stale ? "Logs were added since." : a.review_pending ? "Findings were marked as expected or opened again since. The result does not count that yet." : a.outdated ? "The detections were improved since." : "";
  return (
    <div className="space-y-4">
      {late && job?.state !== "running" && <Note tone="wait" icon={AlertTriangle} action={can && (again ? <Button size="sm" onClick={() => go("upload")}><UploadSimpleIcon />Add logs</Button> : <Button size="sm" busy={starting} onClick={() => void run()}>{n > 0 ? <PlayIcon /> : <ArrowsClockwiseIcon />}{n > 0 ? "Read and analyse" : "Run again"}</Button>)}>{late}</Note>}
      {job?.state === "running" && !saved(job, a) && <Note icon={Info}>This is the result of the analysis before, from {ago(a.ran_at)}. The new one replaces it when it is finished.</Note>}
    </div>
  );
}

/* ---- the attack, counted once ---------------------------------------------------------------- */
type Named = { name: string; severity: string; findings: Finding[]; actors: Set<string> };
function useAttack(a: Analysis, findings: Finding[] | undefined, actors: Actor[] | undefined) {
  const { id } = useCase();
  const base = useMemo(() => {
    const bad = (findings ?? []).filter((f) => grave(f.severity)), used = (actors ?? []).filter((i) => grave(i.max_severity)).sort((p, q) => RANK[q.max_severity!] - RANK[p.max_severity!] || q.findings - p.findings), ips = [...new Set(a.stories.flatMap((s) => s.ips))], named = new Map<string, Named>();
    for (const f of bad) if (f.target) { const n = named.get(f.target) ?? { name: f.target, severity: f.severity, findings: [], actors: new Set<string>() }; n.severity = worse(n.severity, f.severity); n.findings.push(f); if (f.actor) n.actors.add(f.actor); named.set(f.target, n); }
    const times = (a.stories.length ? a.stories.flatMap((s) => [s.first, s.last || s.first]) : bad.flatMap((f) => [f.first, f.last || f.first])).filter(Boolean).sort();
    return { bad, used, ips, named: [...named.values()].sort((p, q) => RANK[q.severity] - RANK[p.severity] || q.findings.length - p.findings.length), first: times[0], last: times.at(-1) };
  }, [a.stories, findings, actors]);
  const top = base.used.slice(0, 10).map((i) => i.actor), by = base.ips.length ? base.ips.slice(0, 5).map((ip) => ({ ip })) : top.slice(0, 5).map((actor) => ({ actor })), ready = Boolean(findings && actors);
  const q = useQuery({ queryKey: [`/assessment/cases/${id}/attack`, top, by], enabled: ready && (top.length > 0 || by.length > 0), staleTime: 60_000, queryFn: async ({ signal }) => {
    const ask = (field: string, f: Record<string, string>) => api.get<Values>(`/assessment/cases/${id}/event-values`, { field, ...f }, signal), [writes, from] = await Promise.all([Promise.all(by.map((f) => ask("event_name", { ...f, writes: "1" }))), Promise.all(top.map((actor) => ask("ip", { actor })))]), sum = new Map<string, number>();
    for (const w of writes) for (const v of w.values) sum.set(v.value, (sum.get(v.value) ?? 0) + v.count);
    return { writes: [...sum].map(([name, n]) => ({ name, n })).sort((x, y) => y.n - x.n), from: new Map(top.map((x, i) => [x, from[i].values])) };
  } });
  return { ...base, writes: q.data?.writes, from: q.data?.from, failed: Boolean(q.error && !q.data), active: base.bad.length > 0 || a.stories.length > 0 };
}
type Attack = ReturnType<typeof useAttack>;

function Verdict({ a, x, findings, people }: { a: Analysis; x: Attack; findings: Finding[]; people: number }) {
  const { go } = useCase(), [tone, words] = VERDICTS[a.verdict] ?? ["wait", "What the analysis found"], bad = tone === "bad", Sign = bad ? SirenIcon : tone === "good" ? ShieldCheckIcon : WarningDiamondIcon, crit = x.bad.filter((f) => f.severity === "critical").length;
  const tactics = useMemo(() => { const m = new Map<string, { name: string; at: string; severity: string; n: number }>(), add = (name: string, at: string, severity: string, n: number) => { if (!name) return; const k = name.toLowerCase(), t = m.get(k); m.set(k, { name: t?.name ?? name, at: !t || (at && at < t.at) ? at : t.at, severity: worse(t?.severity ?? "info", severity), n: (t?.n ?? 0) + n }); }; for (const f of findings) add(f.tactic, f.first, f.severity, 1); for (const s of a.stories) for (const t of s.tactics) add(t, s.first, "info", 0); return [...m.values()].sort((p, q) => p.at.localeCompare(q.at)); }, [findings, a.stories]);
  return (
    <Panel body="p-0" className="overflow-hidden">
      <div className="flex flex-wrap items-start gap-x-5 gap-y-4 px-6 py-6">
        <span aria-hidden className={cn("grid size-12 shrink-0 place-items-center rounded-lg", bad ? "bg-bad-soft text-bad-ink" : tone === "good" ? "bg-good-soft text-good-ink" : "bg-wait-soft text-wait-ink")}><Sign weight="fill" className="size-6" /></span>
        <div className="min-w-0 flex-1 basis-80">
          <h2 className="text-xl">{x.active ? a.verdict : "No sign of an attacker"}</h2>
          <p className="text-ink-2">{x.active ? `${words}. ${x.bad.length ? `${int(crit)} critical and ${plural(x.bad.length - crit, "high finding")}${a.stories.length ? `, connected to ${plural(a.stories.length, "incident")}` : ""}.` : `${plural(findings.length, "weaker finding")}${a.stories.length ? ` in ${plural(a.stories.length, "incident")}` : ""}.`}` : `Nothing critical or high and no attack chain in ${int(a.events_analyzed)} events.${findings.length ? ` ${plural(findings.length, "weaker finding")} to confirm with the owners.` : ""}`}</p>
          {a.reasons.length > 0 && <ul className="mt-4 max-w-[90ch] space-y-2">{a.reasons.map((r) => <li key={r} className="flex gap-3"><span aria-hidden className={cn("mt-[0.6em] size-1.5 shrink-0 rounded-full", bad ? "bg-bad" : tone === "good" ? "bg-good" : "bg-wait")} />{r}</li>)}</ul>}
        </div>
        {findings.length > 0 && <Button look={x.bad.length ? "primary" : "plain"} onClick={() => go("findings", x.bad.length ? { min: "high" } : {})}>{x.bad.length ? `Open ${int(x.bad.length)} critical and high` : `Look at ${findings.length === 1 ? "it" : `the ${int(findings.length)}`}`}<ArrowRightIcon /></Button>}
      </div>
      {x.active && <div className="grid grid-cols-2 gap-px border-t bg-line md:grid-cols-3 xl:grid-cols-5 max-md:[&>:last-child]:col-span-2 md:max-xl:[&>:last-child]:col-span-2">
        <Fact label="Lasted" value={x.first && x.last ? lasted((Date.parse(x.last) - Date.parse(x.first)) / 1000) : "–"} note={x.first && x.last && between(x.first, x.last)} title={x.first && x.last && `${utcFull(x.first)} to ${utcFull(x.last)} UTC`} />
        <Fact label="Identities used" value={x.used.length} note={`of ${int(people)} in the logs`} hot={x.used.length > 0} onClick={() => go("identities")} />
        <Fact label="Addresses" value={x.ips.length} note={x.ips.slice(0, 2).join(", ") || "in no incident"} title={x.ips.join("\n")} onClick={x.ips.length === 1 ? () => go("events", { ip: x.ips[0] }) : undefined} />
        <Fact label="Named in findings" value={x.named.length} note={x.named.slice(0, 2).map((n) => n.name).join(", ")} title={x.named.map((n) => n.name).join("\n")} />
        <Fact label="Changes made" value={x.failed ? "–" : x.writes ? x.writes.reduce((n, w) => n + w.n, 0) : "…"} note={x.ips.length ? "from these addresses" : "by these identities"} onClick={() => go("events", { writes: "1", ...(x.ips.length === 1 ? { ip: x.ips[0] } : {}) })} />
      </div>}
      {tactics.length > 0 && <div className="flex flex-wrap items-center gap-x-1.5 gap-y-2 border-t px-6 py-4"><span className="mr-2 text-ink-2">{a.stories.length ? "How it went" : "What was seen"}</span>{tactics.map((t, i) => <span key={t.name} className="flex items-center gap-1.5"><button type="button" title={`First seen ${utc(t.at)} UTC`} onClick={() => (t.n ? go("findings", { q: t.name }) : go("incidents"))} className="inline-flex items-center gap-2 rounded-md border bg-surface px-2.5 py-1 transition-colors hover:border-ink-3 hover:bg-soft"><span aria-hidden className="size-2 rounded-full" style={{ background: sevColor(t.severity) }} />{t.name}{t.n > 1 && <span className="num text-ink-3">{t.n}</span>}</button>{i < tactics.length - 1 && <span aria-hidden className="text-ink-3">›</span>}</span>)}</div>}
      <p className="flex flex-wrap gap-x-4 gap-y-1 border-t bg-soft px-6 py-3 text-sm text-ink-2"><span title={`${utcFull(a.ran_at)} UTC`}>Analysed {ago(a.ran_at)}</span><span>{int(a.events_analyzed)} events{a.seconds !== null && ` in ${lasted(a.seconds)}`}</span>{a.cleared > 0 && <button type="button" onClick={() => go("findings", { status: "cleared" })} className="underline-offset-2 hover:text-ink hover:underline">{int(a.cleared)} marked as expected</button>}</p>
    </Panel>
  );
}

/** What the worst findings say to do, each piece of advice once. */
function Respond({ findings }: { findings: Finding[] }) {
  const { finding } = useCase(), worst = [...findings].filter((f) => grave(f.severity)).sort((p, q) => RANK[q.severity] - RANK[p.severity] || p.first.localeCompare(q.first)).slice(0, 15), [all, setAll] = useState(false), { id } = useCase(), ids = worst.map((f) => f.id);
  const q = useQuery({ queryKey: [`/assessment/cases/${id}/respond`, ids], enabled: ids.length > 0, staleTime: 300_000, queryFn: async ({ signal }) => { const l = await Promise.all(ids.map((f) => api.get<{ id: string; remediation: string }>(`/assessment/cases/${id}/findings/${encodeURIComponent(f)}`, undefined, signal).catch(() => null))), m = new Map<string, string[]>(); for (const f of l) if (f?.remediation) m.set(f.remediation, [...(m.get(f.remediation) ?? []), f.id]); return [...m].map(([text, of]) => ({ text, of })); } });
  const shown = all ? q.data : q.data?.slice(0, 5);
  return (
    <Panel title="Do this now" about="From the critical and high findings, the worst first" body="p-0" className="flex flex-col">
      {!ids.length ? <p className="px-5 py-4 text-ink-2">Nothing critical or high is open.</p> : q.error ? <Problem error={q.error} retry={() => q.refetch()} /> : !shown ? <div className="space-y-4 p-5">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-10" />)}</div> : (
        <ol className="divide-y border-t">{shown.map((r, i) => { const f = worst.find((w) => w.id === r.of[0])!; return <li key={r.text}><button type="button" onClick={() => finding(f.id)} className="item flex w-full gap-3.5 px-5 py-3.5 text-left -outline-offset-2 hover:bg-soft"><span aria-hidden className="num grid size-6 shrink-0 place-items-center rounded-full bg-sunken text-sm font-medium text-ink-2">{i + 1}</span><span className="min-w-0"><span className="line-clamp-3">{r.text}</span><span className="mt-1 flex items-center gap-2 text-sm text-ink-3"><Severity value={f.severity} bare /><span className="truncate">{f.title}{r.of.length > 1 && ` and ${r.of.length - 1} more`}</span></span></span></button></li>; })}</ol>
      )}
      {(q.data?.length ?? 0) > 5 && <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className="mt-auto w-full border-t px-5 py-3 text-left font-medium text-ink-2 -outline-offset-2 transition-colors hover:bg-soft hover:text-ink">{all ? "Show fewer" : `Show all ${q.data!.length}`}</button>}
    </Panel>
  );
}

/* ---- how far it reaches ----------------------------------------------------------------------- */
const FEW = 8;
function Blast({ x, stories }: { x: Attack; stories: Analysis["stories"] }) {
  const { go, finding } = useCase(), [view, setView] = useState("graph"), [tab, setTab] = useState("ids"), [all, setAll] = useState(false);
  const ips = useMemo(() => { const m = new Map<string, { ip: string; story: boolean; n: number; by: string[] }>(x.ips.map((ip) => [ip, { ip, story: true, n: 0, by: [] }])); for (const [actor, l] of x.from ?? []) for (const v of l) { const r = m.get(v.value) ?? { ip: v.value, story: false, n: 0, by: [] }; r.n += v.count; r.by.push(actor); m.set(v.value, r); } return [...m.values()].sort((p, q) => Number(q.story) - Number(p.story) || q.n - p.n); }, [x.ips, x.from]);
  const some = <T,>(l: T[]) => (all ? l : l.slice(0, FEW)), n = { ids: x.used.length, ips: ips.length, named: x.named.length, writes: x.writes?.length ?? 0 }[tab] ?? 0, wait = !x.from && !x.failed, none = (text: string) => <p className="px-5 py-8 text-center text-ink-2">{text}</p>;
  return (
    <Panel title="How far it reaches" about="From where, through whom, and to what" body="p-0" className="overflow-hidden" actions={<Segmented label="View" value={view} onChange={setView} items={[{ key: "graph", label: "Graph" }, { key: "table", label: "Table" }]} />}>
      {view === "graph" ? <div className="border-t"><Graph x={x} ips={ips} stories={stories} /></div> : (
        <>
          <Tabs label="How far it reaches" value={tab} onChange={(v) => { setTab(v); setAll(false); }} className="px-5" items={[{ key: "ids", label: "Identities", count: x.used.length }, { key: "ips", label: "Addresses", count: ips.length }, { key: "named", label: "Named in findings", count: x.named.length }, { key: "writes", label: "Changes made", count: x.writes?.length }]} />
          {tab === "ids" && (x.used.length ? <Table label="Identities used" head={["Identity", "Severity", { label: "Came from", cut: 1 }, { label: "Target", cut: 2 }, { label: "Findings", className: "text-right" }, { label: "Events", className: "text-right" }]}>{some(x.used).map((i) => { const from = x.from?.get(i.actor), about = x.named.filter((t) => t.actors.has(i.actor)); return <tr key={i.actor}><td><span className="flex items-center gap-3"><ActorMark actor={i.actor} person={i.nature === "human"} /><span className="min-w-0"><Value k="actor" v={i.actor} className="block max-w-64 truncate font-medium">{short(i.actor)}</Value><span className="block text-sm text-ink-3">{i.kind}</span></span></span></td><td><Severity value={i.max_severity!} /></td><td className="font-mono text-[0.92em]">{from ? <>{[...from].sort((p, q) => Number(x.ips.includes(q.value)) - Number(x.ips.includes(p.value)) || q.count - p.count).slice(0, 2).map((v) => <Value key={v.value} k="ip" v={v.value} className={cn("block", x.ips.includes(v.value) && "text-bad-ink")} />)}{from.length > 2 && <span className="font-sans text-ink-3">and {from.length - 2} more</span>}</> : <span className="font-sans text-ink-2">{plural(i.ips, "address", "addresses")}</span>}</td><td className="max-w-64">{about.slice(0, 2).map((t) => <span key={t.name} className="block truncate" title={t.name}>{t.name}</span>)}{about.length > 2 && <span className="text-ink-3">and {about.length - 2} more</span>}{!about.length && "–"}</td><td className="num text-right"><button type="button" onClick={() => go("findings", { q: i.actor })} className="underline-offset-2 hover:underline">{int(i.findings)}</button></td><td className="num text-right">{int(i.events)}</td></tr>; })}</Table> : none("No identity has a critical or high finding."))}
          {tab === "ips" && (ips.length ? <Table label="Addresses" head={["Address", { label: "Used by", cut: 1 }, { label: "Events", className: "text-right" }]}>{some(ips).map((r) => <tr key={r.ip}><td><span className="flex flex-wrap items-center gap-2"><Value k="ip" v={r.ip} mono className="font-medium" />{r.story && <Badge tone="bad">In an incident</Badge>}</span></td><td className="max-w-lg truncate text-ink-2" title={r.by.join("\n")}>{r.by.map(short).join(", ") || "–"}</td><td className="num text-right">{r.n ? int(r.n) : "–"}</td></tr>)}</Table> : none(wait ? "Counting …" : "No addresses are known."))}
          {tab === "named" && (x.named.length ? <Table label="Named in findings" head={["Name", "Severity", { label: "Findings", className: "" }, { label: "Identity", cut: 1 }]}>{some(x.named).map((t) => <tr key={t.name}><td className="max-w-72"><span className="block truncate font-medium" title={t.name}>{t.name}</span></td><td><Severity value={t.severity} /></td><td>{t.findings.slice(0, 2).map((f) => <button key={f.id} type="button" onClick={() => finding(f.id)} className="block text-left underline-offset-2 hover:underline">{f.title}</button>)}{t.findings.length > 2 && <button type="button" onClick={() => go("findings", { q: t.name })} className="text-ink-3 hover:underline">and {t.findings.length - 2} more</button>}</td><td className="text-ink-2">{[...t.actors].map(short).join(", ") || "–"}</td></tr>)}</Table> : none("The critical and high findings name nothing in particular."))}
          {tab === "writes" && (x.writes?.length ? <div className="border-t p-5"><Bars label="Changes made" color="var(--bad)" data={some(x.writes).map((w) => ({ key: w.name, label: w.name, value: w.n }))} onPick={(k) => go("events", { event_name: k, writes: "1", ...(x.ips.length === 1 ? { ip: x.ips[0] } : {}) })} /></div> : none(wait ? "Counting …" : x.failed ? "The changes could not be counted. Reload the page to try again." : "Nothing was changed."))}
          {n > FEW && <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className="w-full border-t px-5 py-3 text-left font-medium text-ink-2 -outline-offset-2 transition-colors hover:bg-soft hover:text-ink">{all ? "Show fewer" : `Show all ${int(n)}`}</button>}
        </>
      )}
    </Panel>
  );
}
function Graph({ x, ips, stories }: { x: Attack; ips: { ip: string; story: boolean; n: number }[]; stories: Analysis["stories"] }) {
  const { go } = useCase(), [on, setOn] = useState(""), [lanes, ties] = useMemo(() => {
    const crit = (s?: string | null) => s === "critical", ties: Tie[] = [], danger = new Map<string, number>();
    for (const s of stories) for (const ip of s.ips) danger.set(ip, Math.max(danger.get(ip) ?? 0, RANK[s.severity]));
    for (const [actor, l] of x.from ?? []) for (const v of l) ties.push({ from: `ip:${v.value}`, to: `id:${actor}`, hot: (danger.get(v.value) ?? 0) === 4, words: [`${int(v.count)} events from here`, `${int(v.count)} events with it`] });
    for (const t of x.named) for (const a of t.actors) if (x.used.some((u) => u.actor === a)) ties.push({ from: `id:${a}`, to: `at:${t.name}`, hot: crit(t.severity), words: [t.findings[0].title, "named in its findings"] });
    const l: Lane[] = [
      { key: "ip", title: "Came from", spots: ips.map((i) => ({ id: `ip:${i.ip}`, name: i.ip, line: i.story ? "in an incident" : i.n ? `${int(i.n)} events` : "address", kind: "address", sign: GlobeSimpleIcon, hot: danger.get(i.ip) === 4, weight: (danger.get(i.ip) ?? 0) * 10 + Math.log10(i.n + 1) })) },
      { key: "id", title: "Used", spots: x.used.map((u) => ({ id: `id:${u.actor}`, name: short(u.actor), line: `${u.kind || "Identity"}, ${plural(u.findings, "finding")}`, kind: "identity", sign: FingerprintIcon, hot: crit(u.max_severity), weight: RANK[u.max_severity!] })) },
      { key: "at", title: "Named in findings", spots: x.named.map((t) => ({ id: `at:${t.name}`, name: t.name, line: t.findings[0].title, kind: "resource", sign: KeyIcon, hot: crit(t.severity), weight: RANK[t.severity] })) },
    ];
    return [l.filter((v) => v.spots.length), ties];
  }, [x, ips, stories]);
  const what = on.slice(0, 2), v = on.slice(3), show = () => (what === "ip" ? go("events", { ip: v }) : what === "id" ? go("events", { actor: v }) : go("findings", { q: v }));
  if (!lanes.length) return <p className="px-5 py-8 text-center text-ink-2">The findings name no address, identity or resource.</p>;
  return <><Lanes label="How far it reaches" lanes={lanes} ties={ties} picked={on} onPick={setOn} start={0} most={6} through /><Strip stay={Boolean(on)}>{on ? <><span className="min-w-0 flex-1 basis-60 wrap-anywhere"><b className="font-medium">{what === "id" ? short(v) : v}</b></span><Button size="sm" look="quiet" onClick={() => setOn("")}>Clear</Button><Button size="sm" onClick={show}>{what === "at" ? "Its findings" : "Its events"}<ArrowRightIcon /></Button></> : <p className="text-sm text-ink-2">Choose a card to follow it from the address to what was touched. Red is critical.</p>}</Strip></>;
}

/* ---- the logs themselves ----------------------------------------------------------------------- */
function Refused({ s }: { s: Summary }) {
  const { go } = useCase(), rate = s.events ? s.errors / s.events : 0;
  return (
    <Panel title={<Tip text="Many refused calls in a short time often mean that somebody tries out what is allowed."><span tabIndex={0}>Refused and failed calls</span></Tip>}>
      <p className="flex items-baseline gap-2"><span className={cn("figure text-2xl", rate > 0.1 && "text-bad-ink")}>{(rate * 100).toFixed(1)}%</span><span className="text-ink-2">{int(s.errors)} of {int(s.events)}</span></p>
      <ul className="mt-3 space-y-0.5">{s.top_errors.slice(0, 4).map((e) => <li key={e.v}><button type="button" onClick={() => go("events", { error: e.v })} className="item -mx-2 flex w-[calc(100%+1rem)] justify-between gap-3 rounded-md px-2 py-1 text-left hover:bg-soft"><span className="truncate">{e.v}</span><span className="num text-ink-2">{int(e.n)}</span></button></li>)}{!s.top_errors.length && <li className="text-ink-2">None.</li>}</ul>
    </Panel>
  );
}
const QUALITY: Record<string, ["good" | "wait" | "bad", string]> = { good: ["good", "Good"], partial: ["wait", "In part"], poor: ["bad", "Poor"] };
function Coverage({ a, s }: { a: Analysis; s: Summary }) {
  const { go } = useCase(), c = a.coverage, [tone, word] = QUALITY[c.level] ?? QUALITY.partial, i = c.integrity, list = (l: Summary["accounts"], k: string) => <span className="flex flex-wrap gap-x-3 gap-y-1">{l.slice(0, 8).map((x) => <Value key={x.v} k={k} v={x.v}>{x.name ?? x.v}</Value>)}{l.length > 8 && <span className="text-ink-3">and {l.length - 8} more</span>}</span>;
  const proof = !i.digests ? <>Not provable. There are no digest files, so somebody could have changed the logs before.</> : i.verified !== undefined && i.verified !== null ? `${plural(i.verified, "file")} checked with ${plural(i.digests, "digest")}: ${int(i.modified ?? 0)} changed, ${int(i.listed_missing ?? 0)} missing${i.signatures ? `, signatures ${i.signatures}` : ""}` : `${plural(i.digests, "digest file")}. What they prove is among the findings.`;
  return (
    <Panel title="What the logs cover" about="How much there is, and whether it can be trusted" body="p-0" actions={<Badge tone={tone}>{word}</Badge>} className="overflow-hidden">
      <div className="grid grid-cols-2 gap-px border-y bg-line sm:grid-cols-4">
        <Fact label="Events" value={s.events} note={s.errors ? `${int(s.errors)} failed` : "none failed"} onClick={() => go("events")} /><Fact label="Days" value={s.days_total} note={`${utcDay(s.first)} to ${utcDay(s.last)}`} title={`${utcDate(s.first)} to ${utcDate(s.last)}`} /><Fact label="Identities" value={s.identities ?? s.distinct_actors} onClick={() => go("identities")} /><Fact label="Days missing" value={s.gap_days.length} note={s.gap_days.map((d) => utcDay(d)).join(", ") || "no gaps"} title={s.gap_days.join("\n")} hot={s.gap_days.length > 0} />
      </div>
      <div className="space-y-5 p-5">
        {c.notes.length > 0 && <ul className="space-y-2">{c.notes.map((n) => <li key={n.text} className="flex gap-3"><AlertTriangle aria-hidden className="mt-1 size-4 shrink-0 text-wait-ink" />{n.text}</li>)}</ul>}
        <Rows items={([["Accounts", list(s.accounts, "account")], ["Regions", list(s.regions, "region")], ["Unchanged", <span key="i" className={i.digests ? undefined : "text-wait-ink"}>{proof}</span>], ["Kinds", `${Object.entries(c.categories).map(([k, n]) => `${k} ${int(n)}`).join(", ")}${c.categories.Data ? "" : ", no data events"}`], ["Came as", <button key="s" type="button" onClick={() => go("files")} className="text-left underline-offset-2 hover:underline">{[["trail", c.sources.trail], ["event history", c.sources.event_history], ["export", c.sources.export]].filter(([, n]) => n).map(([k, n]) => `${int(n as number)} from ${k}`).join(", ") || "–"}</button>]] as Row[])} />
        {c.blind_spots.length > 0 && <details className="border-t pt-4"><summary className="cursor-pointer font-medium">What these logs cannot show</summary><ul className="mt-2 space-y-1.5 pl-6 text-ink-2">{c.blind_spots.map((b) => <li key={b} className="list-disc">{b}</li>)}</ul></details>}
      </div>
    </Panel>
  );
}
/** Who and what is seen most. Normal work is on top as a rule, so what belongs to the attack is marked, and added when it is further down. */
function Busiest({ a, s, x }: { a: Analysis; s: Summary; x: Attack }) {
  const { go } = useCase(), [tab, setTab] = useState("actor"), story = a.stories.length > 0, q = useCaseGet<Values>(tab === "ip" && story ? "/event-values" : null, { field: "ip" }), of = (ip: string) => q.data?.values.find((v) => v.value === ip)?.count ?? 0;
  const rows = ({ actor: s.top_actors, ip: s.top_ips, source: s.top_event_sources, region: s.regions }[tab] ?? []).slice(0, 8), bad = new Set(tab === "actor" ? x.used.map((u) => u.actor) : tab === "ip" ? x.ips : []), below = (tab === "actor" ? x.used.map((u) => ({ v: u.actor, n: u.events })) : tab === "ip" ? x.ips.map((v) => ({ v, n: of(v) })) : []).filter((r) => !rows.some((o) => o.v === r.v) && r.n > 0).sort((p, r) => r.n - p.n).slice(0, 6);
  const sum = tab === "actor" ? x.used.reduce((n, u) => n + u.events, 0) : [...x.ips].reduce((n, ip) => n + of(ip), 0), say = tab === "actor" && x.used.length ? `The ${x.used.length === 1 ? "identity" : `${x.used.length} identities`} with critical or high findings made ${share(sum, s.events)} of all calls.` : tab === "ip" && sum > 0 && !s.pruned ? `The addresses of the incidents made ${share(sum, s.events)} of all calls.` : "";
  const bar = (r: { v: string; n: number }) => ({ key: r.v, value: r.n, note: share(r.n, s.events), label: <span className="flex min-w-0 items-center gap-2" title={r.v}><span className={cn("truncate", tab === "ip" && "font-mono text-[0.92em]")}>{tab === "actor" ? short(r.v) : tab === "source" ? service(r.v) : r.v}</span>{bad.has(r.v) && <Badge tone="bad">In the attack</Badge>}</span> }), pick = (v: string) => go("events", { [tab]: tab === "source" ? service(v) : v }), top = Math.max(1, ...[...rows, ...below].map((r) => r.n));
  return (
    <Panel title="Seen most" about={say || "Who made the calls, from where, and to what"} body="p-0">
      <Tabs label="Seen most" value={tab} onChange={setTab} className="px-5" items={[{ key: "actor", label: "Identities" }, { key: "ip", label: "Addresses" }, { key: "source", label: "Services" }, { key: "region", label: "Regions" }]} />
      <div className="p-5"><Bars label="Seen most" data={rows.map(bar)} max={top} onPick={pick} />{below.length > 0 && <><p className="mb-3 mt-6 border-t pt-4 text-sm text-ink-2">Also in the attack, further down</p><Bars label="Also in the attack" data={below.map(bar)} max={top} color="var(--bad)" onPick={pick} /></>}</div>
    </Panel>
  );
}
