/** What changed: single changes, how many a day, and those that are one piece of work. */
import { file, missing, pick, type Ask, type Row } from "./store";

const day = (t: string | number, zone: string) => new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(t));
const near = new Map<string, string>(), dayOf = (t: string, zone: string) => { const k = t + zone; let d = near.get(k); if (!d) near.set(k, (d = day(t, zone))); return d; };
/** The filters no list was recorded for. Days are whole days: today and the ones before it. */
export function touches(q: Ask, usual = 0) {
  const zone = q.get("tz") || "UTC", span = Number(q.get("days")) || usual, from = span ? day(Date.now() - (span - 1) * 864e5, zone) : "";
  return { tz: () => true, on: (r: Row, v: string) => dayOf(r.detected_at, zone) === v, days: (r: Row) => Boolean(q.get("on")) || dayOf(r.detected_at, zone) >= from, actor: (r: Row, v: string) => v.split(",").includes(r.actor), object_id: (r: Row, v: string) => r.object_id === v || r.principal_id === v };
}
const recorded = async () => { const all = (await file("changes")).sets as Row[]; return new Map(all.flatMap((s) => s.items.map((i: Row) => [i.id, s] as const))); };
/** The changes asked for that belong to a piece of work. The others only follow from one. */
async function chosen(q: Ask) {
  const sets = await recorded(), days = q.get("days") || "30", ask: Ask = { ...q, get: (k) => (k === "days" ? days : q.get(k)), all: [...q.all.filter(([k]) => k !== "days"), ["days", days]] };
  return { sets, rows: pick("changes", ask, touches(ask, 30)).filter((r) => sets.has(r.id)) };
}
export async function changeDays(q: Ask) {
  const { rows } = await chosen(q), zone = q.get("tz") || "UTC", n = Number(q.get("days")) || 30, none = () => ({ more: 0, less: 0, object: 0, care: 0 }) as Row, by: Record<string, Row> = {}, counts = { total: rows.length, ...none() } as Row, who: Record<string, number> = {};
  for (const r of rows) { (by[dayOf(r.detected_at, zone)] ??= none())[r.effect]++; counts[r.effect]++; if (r.actor) who[r.actor] = (who[r.actor] ?? 0) + 1; }
  return { days: Array.from({ length: Math.min(n, 366) }, (_, i) => day(Date.now() - (Math.min(n, 366) - 1 - i) * 864e5, zone)).map((date) => ({ date, ...none(), ...by[date] })), counts, actors: Object.entries(who).map(([name, x]) => ({ name, n: x })).sort((a, b) => b.n - a.n || (a.name < b.name ? -1 : 1)).slice(0, 50) };
}
export async function changeSets(q: Ask): Promise<Row[]> {
  const { sets, rows } = await chosen(q), by = new Map<Row, number[]>(); for (const r of rows) { const s = sets.get(r.id)!; by.set(s, [...(by.get(s) ?? []), r.id]); }
  return [...by].map(([s, ids]) => { const items = s.items.filter((i: Row) => ids.includes(i.id)); return { id: Math.max(...ids), at: items.map((i: Row) => i.detected_at).sort((a: string, b: string) => Date.parse(b) - Date.parse(a))[0], effect: s.effect, object_class: s.object_class, change_type: s.change_type, actor: s.actor, n: ids.length, platforms: [...new Set(items.map((i: Row) => i.platform))].sort(), items: items.slice(0, 3) }; })
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || b.id - a.id);
}
export async function changeSet(id: string, q: Ask): Promise<Row> {
  const s = (await recorded()).get(Number(id)) as Row | undefined; if (!s) throw missing("This change");
  const here = new Set(pick("changes", { ...q, get: () => "", all: [] }).map((r) => r.id)), items = s.items.filter((i: Row) => here.has(i.id));
  if (!items.length) throw missing("This change");
  return { ...s, items, n: items.length };
}
