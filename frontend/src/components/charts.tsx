"use client";
import Link from "next/link";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { dayMonth, int, short } from "@/lib/format";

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
export function Lines<T extends { date: string }>({ data, series, height = 220, label, format = int, when = dayMonth, min = 0, max: ceil, band }: { data: T[]; series: Series[]; height?: number; label: string; format?: (n: number) => string; when?: (d: string) => string; min?: number; max?: number; band?: [from: number, to: number, name: string] }) {
  const [ref, width] = useWidth();
  const [at, setAt] = useState<number | null>(null), [only, setOnly] = useState("");
  const val = (d: T, k: string) => { const v = (d as Record<string, unknown>)[k]; return v === null || v === undefined ? null : Number(v); };
  const max = ceil ?? Math.max(1, ...data.flatMap((d) => series.map((s) => val(d, s.key) ?? 0)));
  const ys = ticks(max - min).map((t) => t + min).filter((t) => !ceil || t <= ceil), top = ceil ?? ys[ys.length - 1], m = { l: 34, r: 12, t: 10, b: 24 };
  const iw = Math.max(1, width - m.l - m.r), ih = height - m.t - m.b;
  const x = (i: number) => m.l + (data.length < 2 ? iw / 2 : (i / (data.length - 1)) * iw), y = (v: number) => m.t + ih - ((v - min) / (top - min)) * ih;
  const every = Math.max(1, Math.ceil(data.length / Math.max(2, Math.floor(iw / 80))));
  const seek = (cx: number) => setAt(Math.max(0, Math.min(data.length - 1, Math.round(((cx - m.l) / iw) * (data.length - 1)))));
  const runs = (k: string) => data.reduce<[number, number][][]>((a, d, i) => { const v = val(d, k); if (v === null) a.push([]); else a[a.length - 1].push([x(i), y(v)]); return a; }, [[]]).filter((r) => r.length);
  return (
    <figure className="min-w-0">
      {series.length > 1 && <Legend series={series} on={setOnly} />}
      <div ref={ref} className="relative" style={{ height }}>
        {width > 0 && data.length > 0 && (
          <svg width={width} height={height} role="img" aria-label={label} tabIndex={0} className="touch-pan-y overflow-visible"
            onPointerMove={(e) => seek(e.clientX - e.currentTarget.getBoundingClientRect().left)} onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)}
            onKeyDown={(e) => { const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0; if (d) { e.preventDefault(); setAt((a) => Math.max(0, Math.min(data.length - 1, (a ?? (d > 0 ? -1 : data.length)) + d))); } }}>
            {band && <g><rect x={m.l} width={iw} y={y(band[1])} height={y(band[0]) - y(band[1])} fill="var(--soft)" /><text x={width - m.r - 6} y={y(band[1]) + 14} textAnchor="end" className="fill-ink-3 text-[11px]">{band[2]}</text></g>}
            {ys.map((v) => (
              <g key={v}>
                <line x1={m.l} x2={width - m.r} y1={y(v)} y2={y(v)} stroke="var(--grid)" />
                <text x={m.l - 8} y={y(v) + 4} textAnchor="end" className="num fill-ink-3 text-[11px]">{format(v)}</text>
              </g>
            ))}
            {data.map((d, i) => i % every === 0 && <text key={d.date} x={x(i)} y={height - 6} textAnchor={i === 0 ? "start" : "middle"} className="fill-ink-3 text-[11px]">{when(at12(d.date))}</text>)}
            {at !== null && <line x1={x(at)} x2={x(at)} y1={m.t} y2={m.t + ih} stroke="var(--line-strong)" />}
            {series.map((s) => <g key={s.key} className="dim" opacity={only && only !== s.key ? 0.2 : 1}>{runs(s.key).map((r, i) => r.length > 1 ? <path key={i} className="line" d={curve(r)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" /> : <circle key={i} cx={r[0][0]} cy={r[0][1]} r={3} fill={s.color} />)}</g>)}
            {at !== null && series.map((s) => { const v = val(data[at], s.key); return v !== null && <circle key={s.key} cx={x(at)} cy={y(v)} r={4.5} fill={s.color} stroke="var(--surface)" strokeWidth={2} />; })}
          </svg>
        )}
        {at !== null && data[at] && <Bubble x={x(at)} width={width} title={when(at12(data[at].date))} rows={series.map((s) => [s, val(data[at], s.key) === null ? "–" : format(val(data[at], s.key)!)])} />}
      </div>
      <TableView caption={label} head={["When", ...series.map((s) => s.label)]} rows={data.map((d) => [when(at12(d.date)), ...series.map((s) => (val(d, s.key) === null ? "–" : format(val(d, s.key)!)))])} />
    </figure>
  );
}
/** Pointing at a name brings its line forward. */
const Legend = ({ series, on }: { series: Series[]; on: (key: string) => void }) => <figcaption className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-2">{series.map((s) => <span key={s.key} onPointerEnter={() => on(s.key)} onPointerLeave={() => on("")} className="inline-flex cursor-default items-center gap-1.5 transition-colors hover:text-ink"><span className="size-2 rounded-full" style={{ background: s.color }} />{s.label}</span>)}</figcaption>;
const Bubble = ({ x, width, title, rows }: { x: number; width: number; title: string; rows: [Series, string][] }) => (
  <div role="status" className="pointer-events-none absolute top-1 z-10 min-w-36 rounded-md border bg-surface px-3 py-2.5 text-sm shadow-pop" style={x > width / 2 ? { right: width - x + 12 } : { left: x + 12 }}>
    <div className="mb-1 text-ink-2">{title}</div>
    {rows.map(([s, v]) => <div key={s.key} className="flex items-center gap-2 whitespace-nowrap"><span className="size-2 rounded-full" style={{ background: s.color }} /><b className="num font-semibold">{v}</b><span className="text-ink-2">{s.label}</span></div>)}
  </div>
);

/** Columns over time, one on top of the other. The first series stands on the ground. */
export function Columns<T extends { date: string }>({ data, series, height = 200, label, when = dayMonth, onPick }: { data: T[]; series: Series[]; height?: number; label: string; when?: (d: string) => string; onPick?: (d: T) => void }) {
  const [ref, width] = useWidth(), [at, setAt] = useState<number | null>(null), [only, setOnly] = useState(""), val = (d: T, k: string) => Number((d as Record<string, unknown>)[k] ?? 0);
  const ys = ticks(Math.max(1, ...data.map((d) => series.reduce((a, s) => a + val(d, s.key), 0)))), top = ys[ys.length - 1], m = { l: 38, r: 4, t: 10, b: 24 }, iw = Math.max(1, width - m.l - m.r), ih = height - m.t - m.b, step = iw / Math.max(1, data.length), w = Math.min(24, Math.max(2, step * 0.62));
  const every = Math.max(1, Math.ceil(data.length / Math.max(2, Math.floor(iw / 70)))), mid = (i: number) => m.l + step * (i + 0.5);
  return (
    <figure className="min-w-0">
      {series.length > 1 && <Legend series={series} on={setOnly} />}
      <div ref={ref} className="relative" style={{ height }}>
        {width > 0 && (
          <svg width={width} height={height} role="img" aria-label={label} tabIndex={0} className={cn("touch-pan-y", onPick && "cursor-pointer")} onPointerMove={(e) => setAt(Math.max(0, Math.min(data.length - 1, Math.floor((e.clientX - e.currentTarget.getBoundingClientRect().left - m.l) / step))))} onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)} onClick={() => at !== null && onPick?.(data[at])}
            onKeyDown={(e) => { const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0; if (d) { e.preventDefault(); setAt((a) => Math.max(0, Math.min(data.length - 1, (a ?? (d > 0 ? -1 : data.length)) + d))); } else if (e.key === "Enter" && at !== null) onPick?.(data[at]); }}>
            {ys.map((v) => <g key={v}><line x1={m.l} x2={width - m.r} y1={m.t + ih - (v / top) * ih} y2={m.t + ih - (v / top) * ih} stroke="var(--grid)" /><text x={m.l - 8} y={m.t + ih - (v / top) * ih + 4} textAnchor="end" className="num fill-ink-3 text-[11px]">{short(v)}</text></g>)}
            {at !== null && <rect x={m.l + step * at} y={m.t} width={step} height={ih} fill="var(--sunken)" />}
            {data.map((d, i) => { let base = m.t + ih; const parts = series.map((s) => ({ s, h: (val(d, s.key) / top) * ih })).filter((p) => p.h > 0); return <g key={d.date}>{parts.map((p, n) => { const last = n === parts.length - 1, h = Math.max(1.5, p.h - (last ? 0 : 2)), r = last ? Math.min(4, w / 2, h) : 0; base -= p.h; const yy = base + (last ? 0 : 2) + (p.h - (last ? 0 : 2) - h), x0 = mid(i) - w / 2; return <path key={p.s.key} className="dim" opacity={only && only !== p.s.key ? 0.2 : 1} fill={p.s.color} d={`M${x0},${yy + h}V${yy + r}q0,${-r} ${r},${-r}h${w - 2 * r}q${r},0 ${r},${r}V${yy + h}z`} />; })}</g>; })}
            {data.map((d, i) => i % every === 0 && <text key={d.date} x={mid(i)} y={height - 6} textAnchor="middle" className="fill-ink-3 text-[11px]">{when(at12(d.date))}</text>)}
          </svg>
        )}
        {at !== null && data[at] && <Bubble x={mid(at)} width={width} title={when(at12(data[at].date))} rows={series.map((s) => [s, int(val(data[at], s.key))])} />}
      </div>
      <TableView caption={label} head={["When", ...series.map((s) => s.label)]} rows={data.map((d) => [when(at12(d.date)), ...series.map((s) => int(val(d, s.key)))])} />
    </figure>
  );
}

const WEEK = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
/** One square per hour of the week, from Monday. The darker, the more happened. */
export function WeekHours({ hours, label }: { hours: number[]; label: string }) {
  const top = Math.max(1, ...hours), [at, setAt] = useState<number | null>(null), say = (i: number) => `${WEEK[Math.floor(i / 24)]}, ${String(i % 24).padStart(2, "0")}:00: ${int(hours[i])}`;
  return (
    <figure className="min-w-0">
      <div role="img" aria-label={label} className="grid grid-cols-[2.25rem_repeat(24,minmax(0,1fr))] gap-[3px]" onPointerLeave={() => setAt(null)}>
        {WEEK.map((d, r) => [<span key={d} className="self-center text-xs text-ink-3">{d.slice(0, 3)}</span>, ...Array.from({ length: 24 }, (_, h) => { const i = r * 24 + h, n = hours[i] ?? 0; return <span key={i} onPointerEnter={() => setAt(i)} className="h-[18px] rounded-[3px] outline-offset-1 outline-ink-3 hover:outline-[1.5px]" style={{ background: n ? `color-mix(in oklab, var(--series-1) ${Math.round(18 + 82 * Math.sqrt(n / top))}%, var(--sunken))` : "var(--sunken)" }} />; })])}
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
            <Row type={onPick ? "button" : undefined} onClick={onPick ? () => onPick(d.key) : undefined} className={cn("group col-span-3 grid grid-cols-subgrid items-center text-left", onPick && "rounded-md hover:bg-sunken", picked === d.key && "bg-sunken")}>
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
