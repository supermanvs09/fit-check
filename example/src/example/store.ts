/* eslint-disable @typescript-eslint/no-explicit-any -- recorded answers of the server; their shapes are in lib/types.ts */
/** The recorded example company: rows, the filters over them, and what the pages show for each platform or connection. */
export type Row = Record<string, any>;
type Sets = Record<string, Record<string, Set<number>>>;
export type List = { id: string; rows: Row[]; sets: Sets; orders: Record<string, number[]>; more: Row; at: Map<string, number>; scope: Record<string, Set<number>> };
export type Ask = { get: (k: string) => string; list: (k: string) => string[]; all: [string, string][] };

export class Refuse extends Error { constructor(public status: number, public code: string, message: string, public data?: unknown) { super(message); } }
export const missing = (what: string) => new Refuse(404, "NOT_FOUND", `${what} does not exist any more`);

/** Times were recorded once. They are moved so that the last read is always a moment ago. */
let move = 0, days = 0;
function today(text: string): string {
  const made = Date.parse(/"made":"([^"]+)"/.exec(text)![1]);
  move ||= Date.now() - made; days ||= Math.floor((made + move) / 864e5) - Math.floor(made / 864e5);
  return text.replace(/"(\d{4}-\d\d-\d\d)(T[\d:.]+(?:Z|[+-]\d\d:\d\d))?"/g, (_, day, time) => (time ? `"${new Date(Date.parse(day + time) + move).toISOString()}"` : `"${new Date(Date.parse(day) + days * 864e5).toISOString().slice(0, 10)}"`));
}
const kept = new Map<string, Promise<any>>();
export function file(name: string): Promise<any> {
  let f = kept.get(name);
  if (!f) { f = fetch(`/example/${name}.json`).then((r) => { if (!r.ok) throw new Error(`example/${name}.json is missing`); return r.text(); }).then((t) => JSON.parse(today(t))); f.catch(() => kept.delete(name)); kept.set(name, f); }
  return f;
}

export let lists: Record<string, List> = {}, views: Record<string, Row> = {}, core: Row = {}, work: Row = {};
export async function open() {
  const [l, v, c, w] = await Promise.all(["lists", "views", "core", "work"].map(file));
  views = v.views; core = c; work = w;
  lists = Object.fromEntries(Object.entries<Row>(l.lists).map(([name, x]) => [name, { id: x.id, rows: x.rows, orders: x.orders, more: x.more, at: new Map(x.rows.map((r: Row, i: number) => [String(r[x.id]), i])),
    sets: Object.fromEntries(Object.entries<Row>(x.sets).map(([k, vs]) => [k, Object.fromEntries(Object.entries(vs).map(([val, ids]) => [val, new Set<number>(ids)]))])),
    scope: Object.fromEntries(Object.entries(views).filter(([k]) => k.startsWith("c:")).map(([k, view]) => [k, new Set<number>(view.scope[name])])) }]));
}

// ── which platforms and connections are looked at ───────────────────────
/** The parts that together make up the choice: one connection each, or one platform when it was recorded as such. Empty means everything. */
export function parts(): string[] {
  const s = core.settings.settings, p: string[] = s.platforms.selected, c: string[] = s.connections.selected;
  if (!p.length && !c.length) return [];
  const ids: string[] = core.names.filter((x: Row) => c.includes(x.id) || p.includes(x.platform)).map((x: Row) => `c:${x.id}`);
  return p.length === 1 && !c.length && views[`p:${p[0]}`] ? [`p:${p[0]}`] : ids;
}
export function inScope(l: List): (i: number) => boolean {
  const p = parts(); if (!p.length) return () => true;
  const sets = p.flatMap((k) => (k.startsWith("p:") ? core.names.filter((x: Row) => x.platform === k.slice(2)).map((x: Row) => l.scope[`c:${x.id}`]) : [l.scope[k]])).filter(Boolean);
  return (i) => sets.some((s) => s.has(i));
}

const NAMES = ["id", "rule_id", "connection_id", "framework", "category", "pillar", "date", "at", "class", "bucket"];
const keyOf = (x: Row) => { const k = NAMES.find((n) => x[n] !== undefined && x[n] !== null); return k ? `${k}:${x[k]}` : `${x.platform ?? ""}/${x.type ?? x.name ?? ""}`; };
const MEAN = /^(score|percent|passed_percent|gain|rank|days_until_expiry|change|penalty_points)$/;
/** Puts what was recorded for several connections together: counts are added, scores are weighed by how many were scored. */
function join(all: any[], name = "", around: Row[] = []): any {
  const v = all.map((x, i) => [x, around[i]] as const).filter(([x]) => x !== null && x !== undefined), one = v[0]?.[0];
  if (v.length < 2) return one ?? null;
  if (typeof one === "number") {
    if (!MEAN.test(name)) return v.reduce((a, [x]) => a + x, 0);
    const w = v.map(([, o]) => Number(o?.subjects ?? o?.evaluated ?? o?.checks ?? 1)), sum = w.reduce((a, x) => a + x, 0) || 1;
    return Math.round((v.reduce((a, [x], i) => a + x * w[i], 0) / sum) * 10) / 10;
  }
  if (Array.isArray(one)) {
    if (typeof one.find((x) => x !== null) === "number") return one.map((_, i) => v.reduce((a, [x]) => a + (x[i] ?? 0), 0));
    const groups = new Map<string, Row[]>();
    for (const [x] of v) for (const r of x) { if (r === null || typeof r !== "object") { groups.set(String(r), [r]); continue; } const k = keyOf(r); groups.set(k, [...(groups.get(k) ?? []), r]); }
    return [...groups.values()].map((g) => (g.length === 1 ? g[0] : join(g)));
  }
  if (typeof one === "object") return Object.fromEntries([...new Set(v.flatMap(([x]) => Object.keys(x)))].map((k) => [k, join(v.map(([x]) => x[k]), k, v.map(([x]) => x))]));
  return one;
}
export const band = (s: number) => (s >= 80 ? "healthy" : s >= 60 ? "fair" : s >= 40 ? "poor" : "critical");
const grade = (s: number) => (s >= 90 ? "A" : s >= 80 ? "B" : s >= 70 ? "C" : s >= 60 ? "D" : s >= 40 ? "E" : "F");
const TOP: Record<string, [by: string, way: 1 | -1, n: number]> = { weakest: ["score", 1, 10], wins: ["gain", -1, 8], fell: ["change", 1, 8], rose: ["change", -1, 8], suggestions: ["used_by", -1, 24], todo: ["rank", 1, 20], changes: ["at", -1, 6], expiring: ["expires_at", 1, 5] };
/** One view, for example home, for what is looked at now. */
export function view(name: string, sub?: string): any {
  const p = parts(), of = (k: string) => (sub ? views[k][name][sub] : views[k][name]);
  if (p.length < 2) return structuredClone(of(p[0] ?? ""));
  const x = structuredClone(join(p.map(of)));
  for (const o of [x, x?.posture]) if (o && typeof o.score === "number" && "band" in o) { o.band = band(o.score); o.grade = grade(o.score); }
  for (const [k, [by, way, n]] of Object.entries(TOP)) if (Array.isArray(x?.[k])) x[k] = x[k].sort((a: Row, b: Row) => (a[by] < b[by] ? -way : a[by] > b[by] ? way : 0)).slice(0, n);
  for (const o of [x, x?.charts, x?.posture]) for (const v of Object.values(o ?? {})) if (Array.isArray(v) && v[0] && typeof v[0].count === "number" && !("date" in v[0]) && !("bucket" in v[0])) v.sort((a, b) => b.count - a.count);
  for (const o of [x, x?.charts, x?.posture]) for (const v of Object.values(o ?? {})) if (Array.isArray(v) && v[0] && (("date" in v[0]) || ("at" in v[0] && "score" in v[0]))) v.sort((a, b) => ((a.date ?? a.at) < (b.date ?? b.at) ? -1 : 1));
  return x;
}

// ── lists ───────────────────────────────────────────────────────────────
/** What the search box of each list looks at, the same as on the server. */
const WORDS: Record<string, string[]> = {
  identities: ["display_name", "resource_path", "native_id", "owner_team"], credentials: ["name", "display_name", "principal_name"], roles: ["display_name", "native_id"], groups: ["display_name", "native_id"], resources: ["display_name", "native_id"], changes: ["display_name", "actor", "principal_name"],
  "posture/checks": ["rule_name", "rule_id", "check_title"], "posture/findings": ["subject_name", "rule_name", "rule_id", "native_id"], "posture/subjects": ["name", "native_id", "owner_team"], trusted: ["scope_name", "scope_id", "notes"], alerts: ["title", "detail", "subject_name", "rule_title"], alerts_trial: ["title", "detail", "subject_name", "rule_title"], plans: ["title", "subject_name", "number"],
  exposure: ["repository_path", "file_path", "secret_type", "committer_email"], exposure_history: ["repository_path", "file_path", "secret_type", "committer_email"], repositories: ["path"], incidents: ["id", "title", "accounts"], incident_accounts: ["name", "mail"], incident_accounts_all: ["name", "mail"], incident_critical: ["actor", "mail", "rule_name", "technique", "mitre_id", "entities"], incident_rules: ["rule_name", "rule_id", "subject", "category", "incident_ids"], anomalies: ["principal_name", "observed", "title"], anomalies_trial: ["principal_name", "observed", "title"], behaviour: ["name", "native_id"], investigations: ["title", "summary", "number"], connections: ["display_name", "scope_id", "environment"], users: ["full_name", "email"], audit: ["action", "target_name", "actor_email", "target_id"],
};
export const find = (list: string, id: string): Row | undefined => { const l = lists[list], i = l.at.get(id); return i === undefined ? undefined : l.rows[i]; };
/** The rows that fit, in order. `own` answers the questions no filter was recorded for. */
export function pick(name: string, q: Ask, own: Record<string, (r: Row, v: string) => boolean> = {}, always: Record<string, string> = {}): Row[] {
  const l = lists[name], here = inScope(l), tests: ((i: number) => boolean)[] = [here];
  for (const [k, v] of Object.entries({ ...always, ...Object.fromEntries(q.all) })) {
    if (!v || ["page", "page_size", "sort_by", "sort_order", "search"].includes(k)) continue;
    if (own[k]) tests.push((i) => own[k](l.rows[i], v));
    else if (l.sets[k]) { const s = v.split(",").map((x) => l.sets[k][x]).filter(Boolean); tests.push((i) => s.some((x) => x.has(i))); }
    else throw new Refuse(400, "BAD_REQUEST", `Unknown query parameter "${k}"`);
  }
  const word = q.get("search").trim().toLowerCase(); if (word) tests.push((i) => (WORDS[name] ?? []).some((k) => (typeof l.rows[i][k] === "object" ? JSON.stringify(l.rows[i][k] ?? "") : String(l.rows[i][k] ?? "")).toLowerCase().includes(word)));
  const by = q.get("sort_by"), order = l.orders[`${by} ${q.get("sort_order")}`.trim()] ?? l.orders[by] ?? l.orders[""] ?? l.rows.map((_, i) => i);
  return order.filter((i) => l.rows[i] && tests.every((t) => t(i))).map((i) => l.rows[i]);
}
export function page(rows: Row[], q: Ask, more: Row = {}) {
  const size = Math.min(100, Number(q.get("page_size") || 25)), n = Math.max(1, Number(q.get("page") || 1));
  return { ...more, data: rows.slice((n - 1) * size, n * size), pagination: { page: n, page_size: size, total_count: rows.length, total_pages: Math.ceil(rows.length / size), more: false } };
}
/** How many rows in view belong to all of these choices. */
export function count(name: string, where: Record<string, string>): number {
  const l = lists[name], here = inScope(l), s = Object.entries(where).map(([k, v]) => l.sets[k]?.[v] ?? new Set<number>());
  return l.rows.reduce((n, r, i) => n + Number(Boolean(r) && here(i) && s.every((x) => x.has(i))), 0);
}
/** Moves a row to another choice of a filter, for example from open to closed. */
export function mark(name: string, id: string, k: string, v: string | null) {
  const l = lists[name], i = l.at.get(id); if (i === undefined) return;
  for (const s of Object.values((l.sets[k] ??= {}))) s.delete(i);
  if (v !== null) (l.sets[k][v] ??= new Set()).add(i);
}
export function add(name: string, r: Row, sets: Record<string, string> = {}, conn?: string) {
  const l = lists[name], i = l.rows.push(r) - 1; l.at.set(String(r[l.id]), i);
  for (const o of Object.values(l.orders)) o.unshift(i);
  for (const [k, v] of Object.entries(sets)) mark(name, String(r[l.id]), k, v);
  for (const [k, s] of Object.entries(l.scope)) if (!conn || k === `c:${conn}`) s.add(i);
}
export function drop(name: string, id: string) {
  const l = lists[name], i = l.at.get(id); if (i === undefined) return;
  l.at.delete(id); delete l.rows[i];
  for (const o of Object.values(l.orders)) { const k = o.indexOf(i); if (k >= 0) o.splice(k, 1); }
}
