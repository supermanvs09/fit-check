import { country, int } from "@/lib/format";
import type { Part } from "@/lib/types";
import type { Spoke } from "./charts";

const two = (h: number) => `${String(h % 24).padStart(2, "0")}:00`;
type Habit = { actions: Part[]; resources: Part[]; networks: Part[]; countries: Part[]; day: number[] | null; mean: number; spread: number; odd: string[] };
/** How steady an identity is, trait by trait: how often it does the same thing, from the same place, at the same time, as much as usual. */
export function spokes(h: Habit): Spoke[] {
  const top = (key: string, label: string, v: Part[], kind: string, say = (x: string) => x): Spoke => ({ key, label, value: v[0]?.share ?? 0, said: v[0] ? `${say(v[0].name)}, ${Math.round(v[0].share * 100)}% of its calls` : "Not known yet", odd: h.odd.includes(kind) });
  const day = h.day ?? [], all = day.reduce((a, b) => a + b, 0), busy = [...day].sort((a, b) => b - a).slice(0, 10).reduce((a, b) => a + b, 0), even = h.mean > 0 ? Math.max(0, 1 - h.spread / h.mean) : 0;
  // What a platform does not tell, such as the resource of a sign-in, has no spoke: nothing known is not the same as unsteady.
  return [
    top("a", "Actions", h.actions, "new_action"), top("r", "Resources", h.resources, "new_resource"),
    { key: "h", label: "Hours", value: all ? busy / all : 0, said: all ? `${Math.round((busy / all) * 100)}% of its calls in its 10 busiest hours` : "Not known yet", odd: h.odd.includes("unusual_hour") },
    { key: "v", label: "Volume", value: even, said: `${int(Math.round(h.mean))} calls a day, give or take ${int(Math.round(h.spread))}`, odd: h.odd.includes("volume") },
    top("n", "Network", h.networks, "new_network"), top("c", "Country", h.countries, "new_country", country),
  ].filter((s) => s.said !== "Not known yet");
}
/** The shape in words: what it is steadiest at and what varies most. */
export function steady(v: Spoke[]) { const s = [...v].sort((a, b) => b.value - a.value); return { most: s[0], least: s[s.length - 1] }; }
/** The hours of a day in words: the shortest stretch that holds nearly all the calls. */
export function span(day: number[]) {
  const all = day.reduce((a, b) => a + b, 0);
  if (!all) return "not known yet";
  for (let len = 1; len <= 18; len++) for (let from = 0; from < 24; from++) { let n = 0; for (let i = 0; i < len; i++) n += day[(from + i) % 24]; if (n >= all * 0.93) return `${two(from)} to ${two(from + len)}`; }
  return "around the clock";
}
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
/** The days of a week in words, from its 168 hours. */
export function weekdays(week: number[]) {
  const n = DAYS.map((_, d) => week.slice(d * 24, d * 24 + 24).reduce((a, b) => a + b, 0)), top = Math.max(1, ...n), on = n.map((v) => v > top * 0.25);
  if (on.every(Boolean)) return "Every day";
  if (on.join() === [1, 1, 1, 1, 1, 0, 0].map(Boolean).join()) return "Monday to Friday";
  return DAYS.filter((_, i) => on[i]).join(", ") || "Not known yet";
}
/** The hours of a week added up to one day. */
export const byHour = (week: number[]) => Array.from({ length: 24 }, (_, i) => week.reduce((n, v, k) => n + (k % 24 === i ? v : 0), 0));
