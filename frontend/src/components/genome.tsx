import { country, int, percent, plural, within } from "@/lib/format";
import type { Anomaly, Behave, Part, Trait, Week } from "@/lib/types";
import type { Spoke } from "./charts";

const two = (h: number) => `${String(h % 24).padStart(2, "0")}:00`;
type Habit = { about?: Behave["about"]; source?: Behave["source"]; seen: Behave["seen"]; fresh: Behave["fresh"]; actions: Part[]; networks: Part[]; countries: Part[]; day: number[] | null; mean: number; spread: number; fails: number; week: Week };
const cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase());
/** What it did lately, against what is normal for it, trait by trait. */
export function spokes(h: Habit): Spoke[] {
  const watched = h.source === "monitor", trait = (key: "actions" | "resources" | "networks" | "countries" | "devices", kind: Trait, label: string, one: string, name = (x: string) => x, many = one === "country" ? "countries" : undefined): Spoke => {
    const f = h.fresh[kind], out = f?.count ?? 0, usual = watched ? h.seen[key] : Math.max(0, h.seen[key] - out); // the monitor counts only what it has learned
    return { key, label, out, unknown: !h.seen[key] && !out, normal: h.seen[key] || out ? `${plural(usual, one, many)} ${usual === 1 ? "is" : "are"} normal` : "The platform does not tell", fresh: f && `New: ${f.names.map(name).join(", ")}${out > f.names.length ? ` and ${out - f.names.length} more` : ""}` };
  };
  const most = h.mean + h.spread, busy = most > 0 ? h.week.peak / most : 1, loud = h.fresh.volume, late = h.fresh.unusual_hour, all = h.day?.some(Boolean), fail = h.week.calls ? h.week.failed / h.week.calls : 0, more = Math.max(0, Math.ceil((fail - h.fails - 0.05) / 0.1));
  return [
    watched ? (h.about === "user" ? trait("actions", "new_app", "Apps", "app") : trait("resources", "new_resource", "Resources", "resource")) : trait("actions", "new_action", "Actions", "action"),
    { key: "hours", label: "Hours", out: late?.count ?? 0, unknown: !all, normal: all ? cap(span(h.day!)) : "Not known yet", fresh: late && `${late.names.slice(0, 2).join(", ")}${late.count > 2 ? ` and ${late.count - 2} more` : ""}` },
    { key: "calls", label: watched ? "Sign-ins" : "Calls", out: loud ? Math.max(1, Math.round(busy) - 1) : 0, level: busy, normal: `Up to ${int(Math.round(most))} a day is normal`, fresh: loud?.names[0] },
    { key: "fails", label: "Failures", out: more, normal: `${percent(Math.round(h.fails * 1000) / 10)} of its ${watched ? "sign-ins" : "calls"} fail`, fresh: more ? `${percent(Math.round(fail * 1000) / 10)} in the last 7 days` : undefined },
    trait("networks", "new_network", "Networks", "network"), trait("countries", "new_country", "Countries", "country", country), ...(watched && h.about === "user" ? [trait("devices", "new_device", "Devices", "kind of device", (x) => x, "kinds of device")] : []),
  ];
}
const WORDS: [Trait, string, string][] = [["new_country", "new country", "new countries"], ["new_network", "new network", "new networks"], ["new_device", "new device", "new devices"], ["new_method", "new way to sign in", "new ways to sign in"], ["new_app", "new app", "new apps"], ["new_action", "new action", "new actions"], ["new_resource", "new resource", "new resources"], ["volume", "day with far more calls", "days with far more calls"], ["unusual_hour", "unusual hour", "unusual hours"], ["errors", "new failure", "new failures"], ["other", "other new thing", "other new things"]];
/** What does not fit, in a few words, the most telling first. */
export const misfit = (f: Behave["fresh"]) => WORDS.filter(([k]) => f[k]).map(([k, one, many]) => plural(f[k]!.count, one, many));
/** The same from the whole list of one identity. */
export function freshOf(all: Anomaly[]): Behave["fresh"] {
  const out: Behave["fresh"] = {};
  for (const a of all) if (a.status !== "expected" && within(a.last_at, 30)) { const k = a.kind as Trait, x = (out[k] ??= { count: 0, names: [] }); x.count++; if (x.names.length < 3) x.names.push(a.observed); }
  return out;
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
