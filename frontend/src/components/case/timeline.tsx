"use client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { int, plural } from "@/lib/format";
import { useWidth } from "@/lib/hooks";
import { Severity } from "../labels";
import { Panel, Problem, Segmented, Skeleton, Tip } from "../ui";
import { grave, iso, RANK, sevColor, useCase, utc, utcDay, utcTime, type Analysis, type Finding, type Story, type Summary, type Values } from "./kit";

const HOUR = 3_600_000, DAY = 24 * HOUR, TALL = 248, ROOM = 40, STEPS = [HOUR, 3 * HOUR, 6 * HOUR, 12 * HOUR, DAY, 2 * DAY, 7 * DAY, 14 * DAY, 30 * DAY, 90 * DAY];
type Mark = { tag: string; time: number; severity: string; title: string; finding: string };
/** Every step an incident is made of has a name of its own, like A1. What is grave and in no incident is shown without one. */
function marksOf(stories: Story[], findings: Finding[]): Mark[] {
  const known = new Set<string>(), out: Mark[] = [];
  stories.forEach((s, i) => s.steps.forEach((x, k) => { known.add(String(x.finding_id)); out.push({ tag: `${letter(i)}${k + 1}`, time: Date.parse(x.time), severity: x.severity, title: x.title, finding: String(x.finding_id) }); }));
  for (const f of findings) if (grave(f.severity) && f.first && !known.has(f.id)) out.push({ tag: "", time: Date.parse(f.first), severity: f.severity, title: f.title, finding: f.id });
  return out.filter((m) => !Number.isNaN(m.time)).sort((a, b) => a.time - b.time);
}
export const letter = (i: number) => String.fromCharCode(65 + (i % 26));

/** How much was called, what of it came from the addresses of the incidents, and where each step falls. */
export function Timeline({ a, s, findings, className }: { a: Analysis; s: Summary; findings: Finding[]; className?: string }) {
  const { id, go, finding } = useCase(), marks = useMemo(() => marksOf(a.stories, findings), [a.stories, findings]), [room, frame] = useWidth(), [mode, setMode] = useState("attack"), [over, setOver] = useState<number | null>(null);
  const who = useMemo(() => { const ips = [...new Set(a.stories.flatMap((x) => x.ips))].slice(0, 4); return ips.length ? ips.map((ip) => ({ ip })) : [...new Set(findings.filter((f) => grave(f.severity)).map((f) => f.actor).filter(Boolean))].slice(0, 4).map((actor) => ({ actor })); }, [a.stories, findings]);
  const all = [Date.parse(s.first), Date.parse(s.last)], times = (a.stories.length ? a.stories.flatMap((x) => [x.first, x.last]) : findings.filter((f) => grave(f.severity)).flatMap((f) => [f.first, f.last])).filter(Boolean).map(Date.parse), attack = times.length ? [Math.min(...times), Math.max(...times)] : null;
  const pad = attack ? Math.max((attack[1] - attack[0]) * 0.08, 2 * HOUR) : 0, [r0, r1] = mode === "attack" && attack ? [Math.max(all[0], attack[0] - pad), Math.min(all[1], attack[1] + pad)] : all, w = Math.max(1, room - ROOM), /** As much time in one bar as makes it wide enough to be pressed. */ unit = STEPS.find((v) => (w / ((r1 - r0) / v + 2)) >= 24) ?? 365 * DAY, t0 = Math.floor(r0 / unit) * unit, t1 = Math.max(Math.ceil(r1 / unit) * unit, t0 + unit), field = unit < DAY ? "hour" : "day", each = unit === HOUR ? "hour" : unit < DAY ? `${unit / HOUR} hours` : unit === DAY ? "day" : `${unit / DAY} days`;
  const q = useQuery({ queryKey: [`/assessment/cases/${id}/timeline`, unit, t0, t1, who], enabled: room > 0, staleTime: 60_000, placeholderData: keepPreviousData, queryFn: async ({ signal }): Promise<Bucket[]> => {
    const ask = (f: Record<string, string>) => api.get<Values>(`/assessment/cases/${id}/event-values`, { ...f, field, from: iso(t0), to: iso(t1 - 1000) }, signal), [total, ...some] = await Promise.all([ask({}), ...who.map(ask)]), bin = (v: string) => Math.floor(Date.parse(field === "hour" ? `${v}:00:00Z` : `${v}T00:00:00Z`) / unit) * unit, out = new Map<number, Bucket>();
    for (const v of total.values) { const t = bin(v.value), b = out.get(t); out.set(t, { t, n: (b?.n ?? 0) + v.count, hot: 0 }); }
    for (const l of some) for (const v of l.values) { const b = out.get(bin(v.value)); if (b) b.hot += v.count; }
    return [...out.values()].sort((x, y) => x.t - y.t);
  } });
  const x = (t: number) => ((t - t0) / (t1 - t0)) * w, list = (q.data ?? []).filter((b) => b.t >= t0 && b.t < t1), top = nice(Math.max(1, ...list.map((b) => b.n))), step = STEPS.find((v) => (t1 - t0) / v <= Math.max(2, w / 110)) ?? 180 * DAY, ticks: number[] = [];
  for (let t = Math.ceil(t0 / step) * step; t < t1; t += step) ticks.push(t);
  // Steps that would lie on each other share one mark.
  const groups = marks.filter((m) => m.time >= t0 && m.time <= t1).reduce<{ at: number; items: Mark[] }[]>((l, m) => { const last = l.at(-1), at = x(m.time); if (last && at - last.at < 52) last.items.push(m); else l.push({ at, items: [m] }); return l; }, []);
  const hot = list.reduce((n, b) => n + b.hot, 0), seen = over === null ? null : list.find((b) => b.t === over), from = who.length && "ip" in who[0] ? "the addresses of the incidents" : "the identities with critical or high findings", open = (b: Bucket) => go("events", { from: iso(b.t), to: iso(b.t + unit - 1000) });
  const near = (cx: number) => { const t = t0 + (cx / w) * (t1 - t0); setOver(list.find((b) => t >= b.t && t < b.t + unit)?.t ?? null); };
  return (
    <Panel className={className} title="Activity over time" about={`${s.pruned ? "Kept events" : "Events"} per ${each} in UTC. Choose a bar to see its events.`} actions={attack && <Segmented label="Time" value={mode} onChange={setMode} items={[{ key: "attack", label: a.stories.length ? "Incidents" : "Findings" }, { key: "all", label: "All logs" }]} />}>
      <div ref={frame} className="min-w-0">
        <p className="mb-4 flex flex-wrap gap-x-5 gap-y-1 text-sm text-ink-2">{who.length > 0 && <span className="flex items-center gap-2"><span aria-hidden className="size-2.5 rounded-[3px] bg-bad" />From {from}{hot > 0 && <b className="num font-medium text-ink">{int(hot)}</b>}</span>}<span className="flex items-center gap-2"><span aria-hidden className="size-2.5 rounded-[3px] bg-[var(--series-1)] opacity-45" />{who.length ? "Everything else" : "Events"}</span></p>
        {q.error && !q.data ? <Problem error={q.error} retry={() => q.refetch()} className="mx-0" /> : !room || !q.data ? <Skeleton className="h-52 w-full" /> : (
          <div className="relative" style={{ paddingLeft: ROOM }}>
            <div role="group" aria-label={`Events per ${each}`} className="parts relative" style={{ height: TALL }} onPointerMove={(e) => near(e.clientX - e.currentTarget.getBoundingClientRect().left)} onPointerLeave={() => setOver(null)}>
              {[0, 0.5, 1].map((v) => <span key={v} aria-hidden className="absolute inset-x-0 border-t border-[var(--grid)]" style={{ bottom: `${v * 100}%` }}><span className="num absolute right-full mr-2 -translate-y-1/2 text-xs text-ink-3">{int(Math.round(top * v))}</span></span>)}
              {mode === "all" && attack && <span aria-hidden className="absolute inset-y-0 rounded-sm bg-bad-soft opacity-60" style={{ left: x(attack[0]) - 2, width: Math.max(6, x(attack[1]) - x(attack[0]) + 4) }} />}
              {list.map((b) => { const l = x(b.t), r = x(b.t + unit), slim = 1.5; return (
                <button key={b.t} type="button" aria-label={`${utc(b.t)}: ${plural(b.n, "event")}${b.hot ? `, ${int(b.hot)} from ${from}` : ""}`} onClick={() => open(b)} onFocus={() => setOver(b.t)} onBlur={() => setOver(null)} className={cn("absolute bottom-0 flex h-full flex-col justify-end -outline-offset-1 transition-opacity", over !== null && over !== b.t && "opacity-55")} style={{ left: l + slim, width: Math.max(1, r - l - 2 * slim) }}>
                  <span className="mx-auto flex w-full max-w-9 flex-col justify-end overflow-hidden rounded-t-[4px]" style={{ height: `${Math.max(1.5, (b.n / top) * 100)}%` }}><span className="min-h-0 flex-1 bg-[var(--series-1)] opacity-45" />{b.hot > 0 && <span className="shrink-0 border-t-2 border-surface bg-bad" style={{ height: `${(b.hot / b.n) * 100}%`, minHeight: 4 }} />}</span>
                </button>); })}
              {seen && <div className="pointer-events-none absolute -top-2 z-10 -translate-y-full whitespace-nowrap rounded-md bg-ink px-3 py-2 text-sm text-surface shadow-pop" style={{ left: Math.min(w - 150, Math.max(0, x(seen.t) - 75)) }}><b className="num block font-medium">{unit < DAY ? `${utc(seen.t)}${unit > HOUR ? ` to ${utcTime(seen.t + unit)}` : ""}` : unit === DAY ? utcDay(seen.t) : `${utcDay(seen.t)} to ${utcDay(seen.t + unit - DAY)}`}</b><span className="num block">{plural(seen.n, "event")}</span>{seen.hot > 0 && <span className="num block opacity-80">{int(seen.hot)} from {from}</span>}</div>}
            </div>
            {groups.length > 0 && <div className="relative h-11">{groups.map((g) => { const worst = g.items.reduce((v, m) => ((RANK[m.severity] ?? 0) > (RANK[v] ?? 0) ? m.severity : v), "info"), tags = g.items.map((m) => m.tag).filter(Boolean), name = !tags.length ? String(g.items.length) : g.items.length === 1 ? tags[0] : tags.length === g.items.length && tags[0][0] === tags.at(-1)![0] ? `${tags[0]}–${tags.at(-1)!.slice(1)}` : `${tags[0]} +${g.items.length - 1}`; return (
              <Tip key={g.items[0].tag + g.items[0].finding} text={<>{g.items.slice(0, 7).map((m, i) => <span key={i} className="block">{m.tag && <b className="mr-1.5 font-medium">{m.tag}</b>}{m.title}</span>)}{g.items.length > 7 && <span className="block opacity-80">and {g.items.length - 7} more</span>}</>}>
                <button type="button" aria-label={`${name}: ${g.items.map((m) => m.title).join(", ")}`} onClick={() => (g.items.length === 1 ? finding(g.items[0].finding) : go("incidents"))} className="absolute top-2 inline-flex h-7 min-w-7 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border bg-surface px-2 text-xs font-medium shadow-btn transition-colors hover:border-ink-3" style={{ left: Math.min(Math.max(0, g.at - 14), w - 56) }}><span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: sevColor(worst) }} /><span className="num">{name}</span></button>
              </Tip>); })}</div>}
            <div aria-hidden className="relative h-5">{ticks.map((t) => <span key={t} className="num absolute top-1 -translate-x-1/2 whitespace-nowrap text-xs text-ink-3" style={{ left: Math.min(w - 22, Math.max(18, x(t))) }}>{step < DAY ? (new Date(t).getUTCHours() === 0 ? utcDay(t) : utc(t).slice(-5)) : utcDay(t)}</span>)}</div>
          </div>
        )}
        {a.stories.length > 0 && <ul className="mt-5 flex flex-wrap gap-x-6 gap-y-2 border-t pt-4">{a.stories.slice(0, 6).map((v, i) => <li key={v.id} className="min-w-0"><button type="button" onClick={() => go("incidents", { incident: String(v.id) })} className="flex max-w-full items-center gap-2 text-left hover:underline hover:underline-offset-2"><b className="font-semibold">{letter(i)}</b><Severity value={v.severity} bare /><span className="truncate">{v.title}</span></button></li>)}{a.stories.length > 6 && <li><button type="button" onClick={() => go("incidents")} className="text-ink-2 hover:text-ink hover:underline">and {a.stories.length - 6} more</button></li>}</ul>}
      </div>
    </Panel>
  );
}
type Bucket = { t: number; n: number; hot: number };
/** The next round number, so that the lines behind the bars have one. */
function nice(n: number) { const p = 10 ** Math.floor(Math.log10(n)), v = [1, 1.2, 1.6, 2, 3, 4, 5, 6, 8, 10].map((m) => m * p).find((m) => m >= n && m % 2 === 0); return v ?? 2; }
