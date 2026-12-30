"use client";
import Link from "next/link";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { dayMonth, int} from "@/lib/format";

/*
  Small charts in plain SVG. Rules they all follow: one axis, recessive grid, 2px lines, bars at most 24px with a rounded data end,
  text in text colours, a tooltip for every point, and the same numbers in a table for screen readers and anyone who prefers rows.
*/
function useWidth(): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [w, set] = useState(0);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const o = new ResizeObserver(([e]) => set(e.contentRect.width));
    o.observe(ref.current);
    return () => o.disconnect();
  }, []);
  return [ref, w];
}
function ticks(max: number): number[] {
  if (max <= 0) return [0, 1];
  if (max <= 4) return Array.from({ length: Math.ceil(max) + 1 }, (_, i) => i);
  const raw = max / 4, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw)!;
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step);
}
/** A soft curve that never runs above or below its points (monotone cubic), so it cannot show a value nobody measured. */
function curve(p: [number, number][]): string {
  if (p.length < 3) return p.map(([x, y], i) => `${i ? "L" : "M"}${x},${y}`).join("");
  const n = p.length, d = Array.from({ length: n - 1 }, (_, i) => (p[i + 1][1] - p[i][1]) / (p[i + 1][0] - p[i][0]));
  const m = p.map((_, i) => (i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i])));
  return p.slice(1).reduce((s, [x, y], i) => { const [a, b] = p[i], h = (x - a) / 3; return `${s}C${a + h},${b + m[i] * h} ${x - h},${y - m[i + 1] * h} ${x},${y}`; }, `M${p[0][0]},${p[0][1]}`);
}
export type Series = { key: string; label: string; color: string };

function TableView({ caption, head, rows }: { caption: string; head: string[]; rows: (string | number)[][] }) {
  return (
    <details className="mt-2 text-sm">
      <summary className="w-fit text-ink-2 hover:text-ink">Show as table</summary>
      <div className="mt-2 max-h-64 overflow-auto rounded-md border">
        <table className="w-full text-left" aria-label={caption}>
          <thead className="sticky top-0 bg-surface"><tr>{head.map((h) => <th key={h} className="border-b px-3 py-1.5 font-medium text-ink-2">{h}</th>)}</tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i} className="border-b last:border-0">{r.map((c, j) => <td key={j} className="px-3 py-1">{c}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </details>
  );
}

const at12 = (d: string) => (d.length === 10 ? `${d}T12:00:00` : d);
/** Lines over time, all on one scale. A place without a value stays empty. */
export function Lines<T extends { date: string }>({ data, series, height = 220, label, format = int, when = dayMonth, min = 0, max: ceil, band, area, marks, onPick }: { data: T[]; series: Series[]; height?: number; label: string; format?: (n: number) => string; when?: (d: string) => string; min?: number; max?: number; band?: [from: number, to: number, name: string]; /** With the ground under each line filled in one flat tint. */ area?: boolean; /** Days on which something stands out, with what it was. */ marks?: { date: string; text: string }[]; onPick?: (d: T) => void }) {
  const [ref, width] = useWidth();
  const [at, setAt] = useState<number | null>(null), [only, setOnly] = useState("");
  const val = (d: T, k: string) => { const v = (d as Record<string, unknown>)[k]; return v === null || v === undefined ? null : Number(v); };
  const max = ceil ?? Math.max(1, band && area ? band[1] : 1, ...data.flatMap((d) => series.map((s) => val(d, s.key) ?? 0)));
  const ys = ticks(max - min).map((t) => t + min).filter((t) => !ceil || t <= ceil), top = ceil ?? ys[ys.length - 1], m = { l: 34, r: 12, t: 10, b: 24 };
  const iw = Math.max(1, width - m.l - m.r), ih = height - m.t - m.b;
  const x = (i: number) => m.l + (data.length < 2 ? iw / 2 : (i / (data.length - 1)) * iw), y = (v: number) => m.t + ih - ((v - min) / (top - min)) * ih;
  const every = Math.max(1, Math.ceil(data.length / Math.max(2, Math.floor(iw / 80))));
  const seek = (cx: number) => setAt(Math.max(0, Math.min(data.length - 1, Math.round(((cx - m.l) / iw) * (data.length - 1)))));
  const runs = (k: string) => data.reduce<[number, number][][]>((a, d, i) => { const v = val(d, k); if (v === null) a.push([]); else a[a.length - 1].push([x(i), y(v)]); return a; }, [[]]).filter((r) => r.length);
  // a series that is mostly nothing, such as refused calls, is only drawn where there is some
  const parts = (k: string, first: boolean) => first || !area ? runs(k) : data.reduce<[number, number][][]>((a, d, i) => { const some = [i - 1, i, i + 1].some((j) => data[j] && (val(data[j], k) ?? 0) > 0); if (!some) a.push([]); else a[a.length - 1].push([x(i), y(val(d, k) ?? 0)]); return a; }, [[]]).filter((r) => r.length);
  const said = at !== null && data[at] ? marks?.filter((k) => k.date === data[at].date) ?? [] : [];
  return (
    <figure className="min-w-0">
      {series.length > 1 && <Legend series={series} on={setOnly} />}
      <div ref={ref} className="relative" style={{ height }}>
        {width > 0 && data.length > 0 && (
          <svg width={width} height={height} role="img" aria-label={label} tabIndex={0} className={cn("touch-pan-y overflow-visible", onPick && "cursor-pointer")} onClick={() => at !== null && onPick?.(data[at])}
            onPointerMove={(e) => seek(e.clientX - e.currentTarget.getBoundingClientRect().left)} onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)}
            onKeyDown={(e) => { const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0; if (d) { e.preventDefault(); setAt((a) => Math.max(0, Math.min(data.length - 1, (a ?? (d > 0 ? -1 : data.length)) + d))); } }}>
            {band && <g><rect x={m.l} width={iw} y={y(band[1])} height={y(band[0]) - y(band[1])} fill={area ? "var(--sunken)" : "var(--soft)"} /></g>}
            {ys.map((v) => (
              <g key={v}>
                <line x1={m.l} x2={width - m.r} y1={y(v)} y2={y(v)} stroke="var(--grid)" />
                <text x={m.l - 8} y={y(v) + 4} textAnchor="end" className="num fill-ink-3 text-[11px]">{format(v)}</text>
              </g>
            ))}
            {data.map((d, i) => i % every === 0 && <text key={d.date} x={x(i)} y={height - 6} textAnchor={i === 0 ? "start" : "middle"} className="fill-ink-3 text-[11px]">{when(at12(d.date))}</text>)}
            {at !== null && <line x1={x(at)} x2={x(at)} y1={m.t} y2={m.t + ih} stroke="var(--line-strong)" />}
            {series.map((s, n) => <g key={s.key} className="dim" opacity={only && only !== s.key ? 0.2 : 1}>{area && parts(s.key, n === 0).map((r, i) => r.length > 1 && <path key={i} d={`${curve(r)}L${r[r.length - 1][0]},${m.t + ih}L${r[0][0]},${m.t + ih}Z`} fill={s.color} fillOpacity={0.16} />)}{parts(s.key, n === 0).map((r, i) => r.length > 1 ? <path key={i} className="line" d={curve(r)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" /> : <circle key={i} cx={r[0][0]} cy={r[0][1]} r={3} fill={s.color} />)}</g>)}
            {band && <text x={m.l + 2} y={y(band[1]) - 6} textAnchor="start" stroke={area ? "var(--sunken)" : "var(--soft)"} strokeWidth={4} paintOrder="stroke" className="fill-ink-2 text-[11px]">{band[2]}</text>}
            {marks && [...new Set(marks.map((k) => k.date))].map((d) => { const i = data.findIndex((r) => r.date === d); return i < 0 ? null : <circle key={d} cx={x(i)} cy={y(val(data[i], series[0].key) ?? 0)} r={5.5} fill="var(--series-2)" stroke="var(--surface)" strokeWidth={2.5} />; })}
            {at !== null && series.map((s) => { const v = val(data[at], s.key); return v !== null && <circle key={s.key} cx={x(at)} cy={y(v)} r={4.5} fill={s.color} stroke="var(--surface)" strokeWidth={2} />; })}
          </svg>
        )}
        {at !== null && data[at] && <Bubble x={x(at)} width={width} title={when(at12(data[at].date))} rows={series.map((s) => [s, val(data[at], s.key) === null ? "–" : format(val(data[at], s.key)!)])} said={said.map((k) => k.text)} />}
      </div>
      <TableView caption={label} head={["When", ...series.map((s) => s.label)]} rows={data.map((d) => [when(at12(d.date)), ...series.map((s) => (val(d, s.key) === null ? "–" : format(val(d, s.key)!)))])} />
    </figure>
  );
}
/** Pointing at a name brings its line forward. */
const Legend = ({ series, on }: { series: Series[]; on: (key: string) => void }) => <figcaption className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-2">{series.map((s) => <span key={s.key} onPointerEnter={() => on(s.key)} onPointerLeave={() => on("")} className="inline-flex cursor-default items-center gap-1.5 transition-colors hover:text-ink"><span className="size-2 rounded-full" style={{ background: s.color }} />{s.label}</span>)}</figcaption>;
const Bubble = ({ x, width, title, rows, said }: { x: number; width: number; title: string; rows: [Series, string][]; said?: string[] }) => (
  <div role="status" className="pointer-events-none absolute top-1 z-10 min-w-36 rounded-md border bg-surface px-3 py-2.5 text-sm shadow-pop" style={x > width / 2 ? { right: width - x + 12 } : { left: x + 12 }}>
    <div className="mb-1 text-ink-2">{title}</div>
    {rows.map(([s, v]) => <div key={s.key} className="flex items-center gap-2 whitespace-nowrap"><span className="size-2 rounded-full" style={{ background: s.color }} /><b className="num font-semibold">{v}</b><span className="text-ink-2">{s.label}</span></div>)}
    {said && said.length > 0 && <ul className="mt-1.5 border-t pt-1.5 text-bad-ink">{said.slice(0, 4).map((t, i) => <li key={i}>{t}</li>)}{said.length > 4 && <li>and {said.length - 4} more</li>}</ul>}
  </div>
);

const WEEK = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
/** One square per hour of the week, from Monday. The darker, the more happened. */
export function WeekHours({ hours, label, odd, seen }: { hours: number[]; label: string; /** Hours that do not fit. */ odd?: number[]; /** Hours at which something else happened that did not fit. */ seen?: number[] }) {
  const top = Math.max(1, ...hours), [at, setAt] = useState<number | null>(null), say = (i: number) => `${WEEK[Math.floor(i / 24)]}, ${String(i % 24).padStart(2, "0")}:00: ${int(hours[i])}`;
  return (
    <figure className="min-w-0">
      <div role="img" aria-label={label} className="grid grid-cols-[2.25rem_repeat(24,minmax(0,1fr))] gap-[3px]" onPointerLeave={() => setAt(null)}>
        {WEEK.map((d, r) => [<span key={d} className="self-center text-xs text-ink-3">{d.slice(0, 3)}</span>, ...Array.from({ length: 24 }, (_, h) => { const i = r * 24 + h, n = hours[i] ?? 0; return <span key={i} onPointerEnter={() => setAt(i)} className={cn("h-[18px] rounded-[3px] outline-offset-1 outline-ink-3 hover:outline-[1.5px]", seen?.includes(i) && !odd?.includes(i) && "outline-2 outline-[var(--series-2)]")} style={{ background: odd?.includes(i) ? "var(--series-2)" : n ? `color-mix(in oklab, var(--series-1) ${Math.round(18 + 82 * Math.sqrt(n / top))}%, var(--sunken))` : "var(--sunken)" }} />; })])}
        <span />{Array.from({ length: 24 }, (_, h) => <span key={h} className="num text-center text-[10px] text-ink-3">{h % 6 === 0 ? h : ""}</span>)}
      </div>
      <figcaption className="num mt-1 h-5 text-sm text-ink-2">{at !== null ? say(at) : ""}</figcaption>
      <TableView caption={label} head={["Day", ...Array.from({ length: 24 }, (_, h) => String(h))]} rows={WEEK.map((d, r) => [d, ...hours.slice(r * 24, r * 24 + 24)])} />
    </figure>
  );
}

export type Bar = { key: string; label: React.ReactNode; face?: React.ReactNode; value: number; text?: string; note?: React.ReactNode; href?: string };
/** Horizontal bars with the value at the tip. Good for ranked categories and for a funnel. */
export function Bars({ data, label, color = "var(--progress)", max, onPick, picked }: { data: Bar[]; label: string; color?: string; max?: number; onPick?: (key: string) => void; picked?: string }) {
  const top = max ?? Math.max(1, ...data.map((d) => d.value));
  return (
    <ul aria-label={label} className="parts grid grid-cols-[fit-content(48%)_minmax(2.5rem,1fr)_auto] gap-x-3 gap-y-2.5">
      {data.map((d) => {
        const Row = onPick ? "button" : "div";
        return (
          <li key={d.key} className="dim col-span-3 grid grid-cols-subgrid">
            <Row type={onPick ? "button" : undefined} onClick={onPick ? () => onPick(d.key) : undefined} className={cn("group col-span-3 grid grid-cols-subgrid items-center text-left", onPick && "rounded-md hover:bg-sunken pointer-coarse:py-1.5", picked === d.key && "bg-sunken")}>
              {d.href ? <Link href={d.href} className="truncate text-ink-2 hover:underline">{d.label}</Link> : <span className="flex min-w-0 items-center gap-2 text-ink-2">{d.face}<span className="truncate" title={typeof d.label === "string" ? d.label : undefined}>{d.label}</span></span>}
                <span className="relative h-2.5 overflow-hidden rounded-full bg-[var(--track)]"><span className="absolute inset-y-0 left-0 min-w-0 rounded-full transition-[width] duration-300" style={{ width: d.value > 0 ? `max(0.625rem, ${(d.value / top) * 100}%)` : 0, background: color }} /></span>
              <span className="flex items-baseline gap-2 whitespace-nowrap"><span className="num font-medium">{d.text ?? int(d.value)}</span>{d.note && <span className="num text-sm text-ink-3 max-sm:hidden">{d.note}</span>}</span>
            </Row>
          </li>
        );
      })}
    </ul>
  );
}

/** Progress towards a target, with a mark for where we should be by now. */
export function Meter({ value, target, expected, tone = "brand", label }: { value: number; target: number; expected?: number | null; tone?: "brand" | "wait" | "bad" | "good"; label: string }) {
  const p = target > 0 ? Math.min(100, (value / target) * 100) : 0, e = expected && target > 0 ? Math.min(100, (expected / target) * 100) : null;
  return (
    <div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={target} aria-valuenow={value} className="relative h-2 rounded-full bg-[var(--track)]">
      <div className="h-full rounded-full transition-[width] duration-300" style={{ width: `${p}%`, background: { brand: "var(--progress)", wait: "var(--wait)", bad: "var(--bad)", good: "var(--good)" }[tone] }} />
      {e !== null && e < 100 && <span className="absolute -inset-y-1 w-[3px] rounded-full bg-ink ring-2 ring-surface" style={{ left: `${e}%` }} />}
    </div>
  );
}

/** A share of a whole, split into named parts. */
export function Split({ parts, label }: { parts: { key: string; label: string; value: number; color: string; text?: string }[]; label: string }) {
  const id = useId();
  const total = parts.reduce((a, b) => a + b.value, 0);
  if (!total) return null;
  return (
    <figure aria-labelledby={id}>
      <div className="parts flex h-2.5 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={`${label}: ${parts.map((p) => `${p.label} ${p.value}`).join(", ")}`}>
        {parts.filter((p) => p.value > 0).map((p) => <span key={p.key} className="dim" title={`${p.label}: ${p.text ?? int(p.value)}`} style={{ width: `${(p.value / total) * 100}%`, background: p.color }} />)}
      </div>
      <figcaption id={id} className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-2">
        {parts.map((p) => <span key={p.key} className="inline-flex items-center gap-1.5"><span className="size-2 rounded-sm" style={{ background: p.color }} />{p.label} <b className="num font-semibold text-ink">{p.text ?? int(p.value)}</b></span>)}
      </figcaption>
    </figure>
  );
}

/** The same share of a whole as a ring, with the whole in its middle and every part as a line beside it. */
export function Wheel({ parts, label, unit, className }: { parts: { key: string; label: string; value: number; color: string; href?: string }[]; label: string; unit: string; className?: string }) {
  const total = parts.reduce((a, b) => a + b.value, 0), some = parts.filter((p) => p.value > 0), gap = some.length > 1 ? 1.4 : 0, least = 1.6;
  // the smallest part can still be seen; what it takes, the others give
  const raw = some.map((p) => Math.max(least, (p.value / total) * 100)), sum = raw.reduce((a, b) => a + b, 0), size = raw.map((v) => (v / sum) * 100), from = size.map((_, i) => size.slice(0, i).reduce((a, b) => a + b, 0));
  if (!total) return null;
  return (
    <figure className={cn("@container", className)}>
      <div className="flex flex-col items-center gap-x-7 gap-y-5 @min-[19rem]:flex-row">
        <div className="relative size-36 shrink-0">
          <svg viewBox="0 0 100 100" role="img" aria-label={`${label}: ${parts.map((p) => `${p.label} ${p.value}`).join(", ")}`} className="parts -rotate-90 overflow-visible">
            {some.map((p, i) => <circle key={p.key} className="dim" cx="50" cy="50" r="43" fill="none" stroke={p.color} strokeWidth="11" pathLength={100} strokeDasharray={`${Math.max(0.4, size[i] - gap)} 100`} strokeDashoffset={-from[i] - gap / 2}><title>{`${p.label}: ${int(p.value)}`}</title></circle>)}
          </svg>
          <div aria-hidden className="absolute inset-0 grid place-content-center text-center"><span className="figure text-2xl">{int(total)}</span><span className="text-sm text-ink-3">{unit}</span></div>
        </div>
        <ul className="w-full min-w-0 flex-1 divide-y">
          {parts.map((p) => { const line = <><span aria-hidden className="size-2.5 shrink-0 rounded-[3px]" style={{ background: p.color }} /><span className="min-w-0 flex-1 truncate text-ink-2">{p.label}</span><span className="num font-semibold">{int(p.value)}</span></>;
            return <li key={p.key}>{p.href ? <Link href={p.href} className="pick -mx-2 flex items-center gap-2.5 rounded-md px-2 py-2">{line}</Link> : <span className="flex items-center gap-2.5 py-2">{line}</span>}</li>; })}
        </ul>
      </div>
    </figure>
  );
}

/** The shape of a day or a period, small enough for a row of a table: one line over a flat tint. */
export function Shape({ data, label, title, className }: { data: number[]; label: string; title?: string; className?: string }) {
  const top = Math.max(1, ...data), p = data.map((v, i): [number, number] => [(i / Math.max(1, data.length - 1)) * 144, 30 - (v / top) * 27]), d = curve(p);
  return <svg role="img" aria-label={label} viewBox="0 0 144 32" preserveAspectRatio="none" className={cn("still h-8 w-36 overflow-visible", className)}>{title && <title>{title}</title>}<path d={`${d}L144,31L0,31Z`} fill="var(--series-1)" fillOpacity={0.14} /><path d={d} fill="none" stroke="var(--series-1)" strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" /></svg>;
}
/** A ranked list with each share as a number. What was never there before is marked. */
export function Shares({ items, label, max = 6 }: { items: { key: string; name: React.ReactNode; share: number; face?: React.ReactNode; isNew?: boolean }[]; label: string; max?: number }) {
  if (!items.length) return <p className="text-ink-2">Nothing known yet.</p>;
  return (
    <ul aria-label={label} className="-my-2 divide-y">
      {items.slice(0, max).map((i) => <li key={i.key} className="flex items-center gap-3 py-2.5">{i.face}<span className="min-w-0 flex-1 truncate" title={i.key}>{i.name}</span>{i.isNew && <span className="shrink-0 rounded-sm bg-bad-soft px-1.5 py-0.5 text-xs font-medium text-bad-ink">New</span>}<span className="num w-14 shrink-0 text-right font-medium">{i.share < 0.001 ? "<0.1" : Math.round(i.share * 1000) / 10}%</span></li>)}
      {items.length > max && <li className="py-2.5 text-sm text-ink-2">and {items.length - max} more</li>}
    </ul>
  );
}

export type Spoke = { key: string; label: string; /** How many new things stand outside what is normal. 0 draws it on the ring. */ out: number; /** Below 1 when there is less than normal. */ level?: number; normal: string; /** What is new, in words. */ fresh?: string; /** The platform does not tell this. */ unknown?: boolean };
const RING = 0.52, STEP = 0.12;
/** What something did lately, against what is normal for it. Normal is the ring, so whatever fits draws an even shape;
    each step outside it is one more thing that is new. */
export function Radar({ spokes, label, className, large }: { spokes: Spoke[]; label: string; className?: string; large?: boolean }) {
  const [at, setAt] = useState<number | null>(null), R = 82, C = { x: 150, y: 98 }, W = 300, H = 196, on = at === null ? null : spokes[at], odd = spokes.some((s) => s.out > 0);
  const p = (i: number, r: number): [number, number] => { const a = (i / spokes.length) * 2 * Math.PI - Math.PI / 2; return [Math.round((C.x + Math.cos(a) * r) * 10) / 10, Math.round((C.y + Math.sin(a) * r) * 10) / 10]; };
  const ring = (k: number) => spokes.map((_, i) => p(i, R * k).join()).join(" "), far = (s: Spoke) => (s.out > 0 ? RING + Math.min(4, s.out) * STEP : RING * Math.max(0.35, Math.min(1, s.level ?? 1))), dots = spokes.map((s, i) => p(i, far(s) * R)), inner = spokes.map((s, i) => p(i, Math.min(RING, far(s)) * R));
  const near = (e: React.PointerEvent<SVGSVGElement>) => { const b = e.currentTarget.getBoundingClientRect(), x = ((e.clientX - b.left) / b.width) * W - C.x, y = ((e.clientY - b.top) / b.height) * H - C.y; if (Math.hypot(x, y) > R + 24) return setAt(null); const turn = 2 * Math.PI, a = (Math.atan2(y, x) + Math.PI / 2 + turn) % turn; setAt(Math.round((a / turn) * spokes.length) % spokes.length); };
  return (
    <div className={cn("relative mx-auto", large ? "max-w-[27rem]" : "max-w-[17rem]", className)}>
      <svg role="img" aria-label={`${label}: ${spokes.map((s) => `${s.label}, ${s.out ? s.fresh : s.unknown ? "not known" : "normal"}`).join("; ")}`} viewBox={`0 0 ${W} ${H}`} className="still block w-full overflow-visible" onPointerMove={near} onPointerLeave={() => setAt(null)}>
        {[4, 3, 2, 1].map((k) => <polygon key={k} points={ring(RING + k * STEP)} fill="none" stroke="var(--line)" strokeWidth={k === 4 ? 1 : 0.75} />)}
        {spokes.map((s, i) => { const [x, y] = p(i, R); return <line key={s.key} x1={C.x} y1={C.y} x2={x} y2={y} stroke={at === i ? "var(--line-strong)" : "var(--line)"} strokeWidth={0.75} />; })}
        <polygon points={ring(RING)} fill="var(--surface)" stroke="var(--ink-3)" strokeWidth={0.9} strokeDasharray="3 3" />
        {odd && <path d={`M${dots.map((d) => d.join()).join("L")}ZM${inner.map((d) => d.join()).join("L")}Z`} fillRule="evenodd" fill="var(--series-2)" fillOpacity={0.2} />}
        <polygon points={inner.map((d) => d.join()).join(" ")} fill="var(--series-1)" fillOpacity={0.16} stroke="none" />
        <polygon points={dots.map((d) => d.join()).join(" ")} fill="none" stroke="var(--series-1)" strokeWidth={1.75} strokeLinejoin="round" />
        {dots.map(([x, y], i) => <circle key={spokes[i].key} cx={x} cy={y} r={at === i ? 5 : spokes[i].out ? 4 : 2.5} fill={spokes[i].out ? "var(--series-2)" : "var(--series-1)"} stroke="var(--surface)" strokeWidth={spokes[i].out || at === i ? 1.75 : 1} />)}
        {spokes.map((s, i) => { const [x, y] = p(i, R + 11), side = Math.abs(x - C.x) < 4 ? "middle" : x > C.x ? "start" : "end"; return <text key={s.key} x={x} y={y + (side === "middle" ? (y < C.y ? 1 : 8) : 4)} textAnchor={side} fontSize={large ? 9 : 12} fontWeight={s.out ? 600 : 400} fill={s.out ? "var(--bad-ink)" : at === i ? "var(--ink)" : "var(--ink-2)"} opacity={s.unknown ? 0.55 : 1}>{s.label}</text>; })}
      </svg>
      {on && at !== null && <div role="status" className="pointer-events-none absolute z-20 w-max max-w-[15rem] -translate-x-1/2 -translate-y-full rounded-md border bg-surface px-3 py-2 text-left text-sm shadow-pop" style={{ left: `${(dots[at][0] / W) * 100}%`, top: `calc(${(dots[at][1] / H) * 100}% - 10px)` }}><b className="block font-medium">{on.label}</b><span className="block text-ink-2 wrap-anywhere">{on.normal}</span>{on.fresh && <span className="mt-0.5 block text-bad-ink wrap-anywhere">{on.fresh}</span>}</div>}
    </div>
  );
}
/** What the two layers of the shape are. */
export const RadarKey = ({ className }: { className?: string }) => <p className={cn("flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-2", className)}><span className="flex items-center gap-1.5"><svg aria-hidden viewBox="0 0 14 14" className="size-3.5"><circle cx="7" cy="7" r="5.5" fill="var(--sunken)" stroke="var(--ink-3)" strokeDasharray="2.5 2" /></svg>Normal</span><span className="flex items-center gap-1.5"><span aria-hidden className="h-0.5 w-3.5 rounded-full bg-[var(--series-1)]" />Lately</span><span className="flex items-center gap-1.5"><span aria-hidden className="size-2 rounded-full bg-[var(--series-2)]" />New, does not fit</span></p>;
