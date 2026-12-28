"use client";
import { date as day } from "@/lib/format";
import { useGet } from "@/lib/hooks";
import type { Day } from "@/lib/types";
import { Change, type Stat } from "./stats";

/** The line of a number over a month, without an axis: only which way it went. A small move stays small: the height is never less than an eighth of the value. */
export function Trail({ data, color = "var(--series-1)" }: { data: number[]; color?: string }) {
  const W = 96, H = 34, P = 4, top = Math.max(...data), flat = Math.min(...data) === top, span = Math.max(top - Math.min(...data), top * 0.12, 1), low = top - span;
  const at = data.map((v, i) => [P + (i / Math.max(1, data.length - 1)) * (W - 2 * P), flat ? H / 2 : H - P - ((v - low) / span) * (H - 2 * P)] as const), [x, y] = at[at.length - 1];
  return (
    <svg aria-hidden viewBox={`0 0 ${W} ${H}`} className="still trail h-[34px] w-24 shrink-0 overflow-visible">
      <polyline points={at.map((p) => p.map((n) => n.toFixed(1)).join(",")).join(" ")} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x} cy={y} r="4" fill={color} stroke="var(--surface)" strokeWidth="2" />
    </svg>
  );
}
type Key = Exclude<keyof Day, "date">;
/** Change and line for a number on a page. Empty while there is no history, for example on the first day or for a choice nobody keeps count of. */
export function useTrends(on = true) {
  const q = useGet<Day[]>(on ? "/trends" : null, undefined, { stale: 60_000 });
  return (key: Key, good: "up" | "down" | "none" = "none", color?: string): Pick<Stat, "change" | "spark"> => {
    const days = (q.data ?? []).filter((d) => d[key] !== null), all = days.map((d) => Number(d[key]));
    // Objects that were read for the first time are not growth, so the line starts where there was something.
    const from = all.findIndex((n) => n > 0), used = from < 0 ? [] : all.slice(from);
    if (used.length < 2) return {};
    const by = used[used.length - 1] - used[0], when = day(days[from].date);
    return { change: <Change by={by} good={good} about={`Since ${when}, when it was ${Math.round(used[0])}`} />, spark: used.length > 2 && used.some((n) => n !== used[0]) ? <Trail data={used} color={color} /> : undefined };
  };
}
