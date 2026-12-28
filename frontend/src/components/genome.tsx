import { Shape } from "./charts";

const two = (h: number) => `${String(h % 24).padStart(2, "0")}:00`;
/** A normal day from midnight to midnight as one small shape: office hours, the night, or all day. */
export function DayHours({ hours }: { hours: number[] | null }) {
  const none = !hours || !hours.some(Boolean);
  return none ? <span className="text-ink-3">Not known yet</span> : <Shape data={hours} label={`Works ${span(hours)}`} title={`${span(hours).replace(/^./, (c) => c.toUpperCase())}, UTC`} />;
}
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
