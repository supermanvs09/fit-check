/* eslint-disable @typescript-eslint/no-explicit-any -- see store.ts */
/**
 * Stands in for the server. The dashboard is the same; only this file answers its requests, inside the browser, from the
 * recorded example company. What somebody changes is kept until the tab is closed, and nothing leaves the browser.
 */
import { act } from "./act";
import { activity, summary } from "./calls";
import { incidentCounts, leak, leakCounts, readIncidents, readLeaks, readRepositories } from "./incidents";
import { changeDays, changeSet, changeSets, touches } from "./changes";
import { add, count, core, file, find, inScope, lists, missing, open, page, parts, pick, Refuse, view, views, work, type Ask, type Row } from "./store";

// ── who is here, and what was done so far ───────────────────────────────
type Done = { method: string; path: string; body: any; at: number; who: string };
const KEY = "nhi-example", keep = { get: (): { who: string; done: Done[] } => { try { return JSON.parse(sessionStorage.getItem(KEY) ?? "") as { who: string; done: Done[] }; } catch { return { who: "", done: [] }; } }, set: (v: { who: string; done: Done[] }) => { try { sessionStorage.setItem(KEY, JSON.stringify(v)); } catch { /* it lasts until the page is loaded again */ } } };
let state = { who: "", done: [] as Done[] }, clock = 0, start: Promise<void> | null = null;
/** The time, or the time of what is being done again after the page was loaded. */
export const now = () => clock || Date.now();
export const iso = (t = now()) => new Date(t).toISOString();
export const me = (): Row => find("users", core.people_[state.who])!;
const GRANTS: Record<string, string[]> = { read: ["admin", "operator", "analyst", "viewer"], export: ["admin", "operator", "analyst", "viewer"], write: ["admin", "analyst"], operate: ["admin", "analyst"], approve: ["admin", "operator"], policies: ["admin", "operator"], integrations: ["admin"], exposure: ["admin"], users: ["admin"], waive: ["admin"], "audit.all": ["admin", "operator"] };
export const may = (c: string) => GRANTS[c].includes(me().role);
let last = 100_000;
export const id = (kind: string) => `${kind}-example${++last}`;
export function audit(action: string, type: string, target: string, name: string, details: Row | null = null, outcome = "success") {
  add("audit", { id: ++last, at: iso(), actor_email: me().email, action, target_type: type, target_id: target, target_name: name, outcome, ip: "127.0.0.1", details }, { outcome, area: action.split(".")[0] });
  for (const d of ["1", "7", "30", "90"]) (lists.audit.sets.days[d] ??= new Set()).add(lists.audit.rows.length - 1);
}
/** One-click fixes take a moment, as they do on a real server. */
function settle() {
  for (const p of Object.values<Row>(work.plans)) {
    const r = p.runs[0]; if (!r || !["queued", "running"].includes(r.status)) continue;
    const t = now() - Date.parse(r.requested_at); if (t < 700) continue;
    if (t < 2600) { r.status = "running"; r.started_at ??= iso(); r.steps.forEach((s: Row, i: number) => { s.status = i ? "waiting" : "running"; }); }
    else {
      const at = iso(Date.parse(r.requested_at) + 2600), undo = r.kind === "undo"; r.status = "done"; r.started_at ??= at; r.finished_at = at;
      r.steps.forEach((s: Row) => { s.status = undo ? "undone" : "done"; s.calls = [...(s.calls ?? []), { what: "Example: nothing outside of this browser is changed", at }]; });
      Object.assign(p, undo ? { status: "undone", can_undo: false } : { status: "applied", applied_at: at, applied_by: r.requested_by, can_undo: true, next_read: find("connections", p.connection_id)?.next_read ?? null });
      p.events.unshift({ event: undo ? "undone" : "ran", actor: "one-click fix", at, details: { run: r.id } });
    }
    p.run = { kind: r.kind, status: r.status, error: r.error, requested_at: r.requested_at, finished_at: r.finished_at }; planRow(p);
  }
}
/** Carries what changed in a fix over to the lists. */
export function planRow(p: Row) {
  const row = find("plans", p.id)!; for (const k of Object.keys(row)) if (k in p) row[k] = p[k];
  const l = lists.plans, i = l.at.get(p.id)!; for (const [k, v] of [["status", p.status], ["way", p.way]]) { for (const s of Object.values(l.sets[k])) s.delete(i); (l.sets[k][v] ??= new Set()).add(i); }
  const alive = !["cancelled", "rejected", "verified", "not_fixed", "undone"].includes(p.status);
  for (const f of p.finding_ids) { const x = find("posture/findings", f); if (x) x.plan = alive ? { id: p.id, number: p.number, status: p.status } : x.plan?.id === p.id ? null : x.plan; }
}
async function begin() {
  await open(); state = keep.get();
  core.people_ = Object.fromEntries(lists.users.rows.map((u) => [u.email, u.id]));
  if (!core.people_[state.who]) state.who = state.who ? core.people[0].email : "";
  const who = state.who;
  for (const d of state.done) { clock = d.at; state.who = d.who; settle(); try { await act(d.method, d.path, d.body); } catch { /* it failed the first time too */ } }
  clock = 0; state.who = who;
}

// ── answers ─────────────────────────────────────────────────────────────
const asks = (p: URLSearchParams): Ask => ({ get: (k) => p.get(k) ?? "", list: (k) => (p.get(k) ?? "").split(",").filter(Boolean), all: [...p.entries()] });
const person = (v: string) => (v === "me" ? me().email : v);
const mine = (r: Row, v: string) => (v === "none" ? !r.assigned_to : person(v).split(",").includes(r.assigned_to));
const SEVS = ["critical", "high", "medium", "low", "info"];
/** The numbers above a list. Those that people change are counted, the others were recorded. */
export function counts(name: string): Row {
  const n = (w: Record<string, string>) => count(name, w), c: Row = (["connections", "users"].includes(name) ? structuredClone(views[""].counts[name]) : view("counts", name)) ?? {}; // connections and people are the same whatever is looked at
  if (name === "posture/findings") return { ...c, ...Object.fromEntries(["open", "suppressed", "accepted", "resolved"].map((s) => [s, n({ status: s })])), critical: n({ status: "open", severity: "critical" }), high: n({ status: "open", severity: "high" }) };
  if (name === "alerts") return { ...c, open: n({ status: "open" }), acknowledged: n({ status: "acknowledged" }), closed: n({ status: "closed" }), critical: n({ status: "open", severity: "critical" }), high: n({ status: "open", severity: "high" }), kinds: Object.fromEntries(Object.keys(lists.alerts.sets.kind).map((k) => [k, n({ status: "open", kind: k })])), trial: count("alerts_trial", {}),
    rules: (c.rules ?? []).map((r: Row) => ({ ...r, n: n({ rule_id: r.id }) - n({ rule_id: r.id, status: "closed" }) })).filter((r: Row) => r.n), open_by: Object.fromEntries(["app", "user"].map((k) => [k, Object.fromEntries(SEVS.map((s) => [s, n({ status: "open", about: k, severity: s })]))])) };
  if (name === "anomalies") return { new: n({ status: "new" }), suspicious: n({ status: "suspicious" }), expected: n({ status: "expected" }), closed: n({ status: "closed" }), trial: count("anomalies_trial", {}), identities: new Set(within("anomalies").filter((a) => a.status === "new").map((a) => a.principal_id)).size };
  if (name === "behaviour") return { ...c, to_review: count("anomalies", { status: "new" }) };
  if (name === "exposure") return leakCounts();
  if (name === "incidents") return incidentCounts(c);
  if (name === "plans") return { by_status: Object.fromEntries(Object.keys(lists.plans.sets.status).map((s) => [s, n({ status: s })]).filter(([, x]) => x)), late: lists.plans.rows.filter((p) => late(p)).length, risky: n({ status: "in_review", risk_level: "high" }) };
  if (name === "investigations") return { total: n({}), open: n({ status: "open" }), contained: n({ status: "contained" }), closed: n({ status: "closed" }), identities: new Set(lists.investigations.rows.flatMap((r) => r.subjects.map((s: Row) => s.id))).size };
  if (name === "posture/checks") return { ...Object.fromEntries(["failing", "passing", "no_data", "off"].map((s) => [s, n({ state: s })])), all: n({}) };
  if (name === "connections") return { ...c, paused: n({ status: "suspended" }) };
  if (name === "users") { const u = lists.users.rows.filter(Boolean), on = u.filter((x) => x.is_active); return { ...c, total: u.length, active: on.length, admins: on.filter((x) => x.role === "admin").length, second_step: on.filter((x) => x.mfa_enabled).length, roles: Object.fromEntries(["admin", "operator", "analyst", "viewer"].map((r) => [r, on.filter((x) => x.role === r).length])) }; }
  return c;
}
const late = (p: Row) => Boolean(p.due_at) && Date.parse(p.due_at) < now() && ["in_review", "approved", "not_fixed"].includes(p.status);
const reviewed = (p: Row) => p.created_by === me().email || (work.plans[p.id]?.reviews ?? []).some((r: Row) => r.approver === me().email);
const OPEN_PLAN = ["draft", "in_review", "approved", "applied", "not_fixed"];
const within = (list: string) => { const l = lists[list], here = inScope(l); return l.rows.filter((r, i) => r && here(i)); };

function home() {
  const h = view("home"), sev = (s: string) => count("posture/findings", { status: "open", severity: s }), plans = within("plans");
  h.posture.open = Object.fromEntries(["critical", "high", "medium", "low"].map((s) => [s, sev(s)])); h.posture.total_findings = count("posture/findings", { status: "open" });
  const review = plans.filter((p) => p.status === "in_review" && !reviewed(p)), apply = plans.filter((p) => p.status === "approved" && p.way !== "one_click");
  h.waiting = { alerts: count("alerts", { status: "open" }), critical_alerts: count("alerts", { status: "open", severity: "critical" }), plans_review: review.length, plans_apply: apply.length, plans_open: plans.filter((p) => OPEN_PLAN.includes(p.status)).length, anomalies: count("anomalies", { status: "new" }), leaks: may("exposure") ? count("exposure", { view: "review" }) : 0, incidents: count("incidents", { view: "open" }), investigations: count("investigations", { status: "open" }) };
  const has = new Set(h.todo.map((t: Row) => t.id));
  for (const p of apply) if (!has.has(p.id)) h.todo.unshift({ kind: "plan_apply", id: p.id, title: p.title, detail: p.due_at ? `Due ${p.due_at.slice(0, 10)}` : null, severity: "high", platform: p.platform, at: p.created_at, rank: 1, type: p.type, subject_id: p.subject_id, what: "", ref: "" });
  const still: Record<string, (t: Row) => boolean> = { plan_review: (t) => may("approve") && review.some((p) => p.id === t.id), plan_apply: (t) => may("write") && apply.some((p) => p.id === t.id), alert: (t) => find("alerts", t.id)?.status === "open", anomaly: (t) => find("anomalies", t.id)?.status === "new", leak: (t) => { const x = leak(t.id); return may("exposure") && x?.detection_status === "active" && !x.decision; } };
  h.todo = h.todo.filter((t: Row) => still[t.kind]?.(t) ?? true);
  return h;
}
/** The identities behind what did not fit, one row each, the most serious first. */
function odd(rows: Row[]) {
  const by = new Map<string, Row[]>(); for (const a of rows) by.set(a.principal_id, [...(by.get(a.principal_id) ?? []), a]);
  const list = [...by].map(([i, l]) => { const p = find("identities", i) ?? {}, g = find("behaviour", i), worst = Math.min(...l.map((a) => SEVS.indexOf(a.severity)));
    return { worst, principal_id: i, name: p.display_name ?? l[0].principal_name, platform: l[0].platform, type: p.principal_type ?? l[0].type, about: l[0].about, owner_team: p.owner_team ?? null, is_privileged: p.is_privileged ?? null, last_active_at: p.last_active_at ?? null, connection_name: p.connection_name ?? g?.connection_name ?? null, count: l.length, waiting: l.filter((a) => a.status === "new").length, severity: SEVS[worst], first_at: l.map((a) => a.first_at).sort()[0], last_at: l.map((a) => a.last_at).sort().at(-1), items: [...l].sort((a, b) => Number(b.status === "new") - Number(a.status === "new") || SEVS.indexOf(a.severity) - SEVS.indexOf(b.severity) || b.score - a.score || (a.id < b.id ? -1 : 1)).slice(0, 3).map((a) => ({ kind: a.kind, observed: a.observed, expected: a.expected })), kinds: [...new Set(l.map((a) => a.kind))].sort(), score: p.score ?? null, band: p.band ?? null, baseline: g?.status ?? null, source: g?.source ?? null }; });
  return list.sort((a, b) => Number(b.waiting > 0) - Number(a.waiting > 0) || a.worst - b.worst || (a.last_at === b.last_at ? (a.principal_id < b.principal_id ? -1 : 1) : a.last_at < b.last_at ? 1 : -1)).map(({ worst: _, ...r }) => r);
}
async function graph(q: Ask) {
  const focus = q.get("focus"); if (!focus) return view("graph");
  const g = await file("graph"), depth = Number(q.get("depth") || 2), starts = [focus, ...q.list("also").filter((x) => x !== focus && g.nodes[x]).sort()], only = q.list("relation"), nodes = new Map<string, Row>(); if (!g.nodes[focus]) throw missing("This object");
  for (const x of starts) nodes.set(x, { ...g.nodes[x], depth: 0, more: 0 }); const edges = new Set<Row>();
  for (const [near, far, way] of [["from", "to", 1], ["to", "from", -1]] as const) {
    if (way < 0 && q.get("way") === "out") break;
    let front = new Set(starts);
    for (let d = 1; d <= depth && front.size && nodes.size < 160; d++) {
      const next = new Set<string>();
      for (const e of g.edges as Row[]) if (front.has(e[near]) && (!only.length || only.includes(e.relation))) {
        if (!nodes.has(e[far])) { if (nodes.size >= 160) { nodes.get(e[near])!.more++; continue; } nodes.set(e[far], { ...g.nodes[e[far]], depth: d * way, more: 0 }); next.add(e[far]); }
        edges.add(e);
      }
      front = next;
    }
  }
  return { focus, nodes: [...nodes.values()], edges: [...edges], limited: nodes.size >= 160 };
}
const FINDING = { subject_id: (r: Row, v: string) => r.subject_id === v, rule_id: (r: Row, v: string) => v.split(",").includes(r.rule_id), cause: (r: Row, v: string) => r.rule_name === v, assigned_to: mine, has_plan: (r: Row, v: string) => Boolean(r.plan) === (v === "true") };
/** Findings with the same cause as one row. */
function causes(rows: Row[], q: Ask): Row[] {
  const by = new Map<string, Row[]>(); for (const f of rows) by.set(f.rule_name, [...(by.get(f.rule_name) ?? []), f]);
  const week = now() - 7 * 864e5, first = (l: string[]) => l.reduce((x, y) => (Date.parse(x) <= Date.parse(y) ? x : y)), way = q.get("sort_order") === "asc" ? -1 : 1, sort = q.get("sort_by") || "risk";
  const all = [...by].map(([name, l]): Row => { const free = l.filter((f) => !f.plan), rule = l.map((f) => f.rule_id as string).sort()[0];
    return { name, category: l.map((f) => f.rule_category ?? "").sort().at(-1), n: l.length, planned: l.length - free.length, fresh: l.filter((f) => Date.parse(f.first_seen) > week).length, severity: SEVS[Math.min(...l.map((f) => SEVS.indexOf(f.severity)))], platforms: [...new Set(l.map((f) => f.platform))].sort(), since: first(l.map((f) => f.first_seen)), newest: l.map((f) => f.first_seen).sort((x, y) => Date.parse(y) - Date.parse(x))[0], quick: free.filter((f) => f.one_click).length, fix: find("posture/checks", rule)?.fix ?? "", risk: Math.max(...l.map((f) => f.risk_score)) }; });
  const value = (r: Row) => (sort === "count" ? [r.n] : sort === "newest" ? [Date.parse(r.newest)] : [-SEVS.indexOf(r.severity), r.risk]);
  return all.sort((x, y) => { if (sort === "name") return -way * (x.name.toLowerCase() < y.name.toLowerCase() ? -1 : 1); const m = value(x), k = value(y), i = m.findIndex((v, j) => v !== k[j]); return (i < 0 ? 0 : way * (k[i] - m[i])) || y.n - x.n || (x.name < y.name ? -1 : 1); }).map(({ risk: _, ...r }) => r);
}
/** The ways to something important, without those whose first step was closed here. */
function paths(): Row[] {
  const seen = new Set<string>(), all = (parts().length > 1 ? parts() : [parts()[0] ?? ""]).flatMap((k) => views[k].paths as Row[]).filter((p) => !seen.has(p.id) && seen.add(p.id));
  return all.filter((p) => !p.finding_id || find("posture/findings", p.finding_id)?.status === "open").map((p): Row => ({ ...p, planned: p.planned || Boolean(p.finding_id && find("posture/findings", p.finding_id)?.plan) })).sort((x, y) => (parts().length > 1 ? SEVS.indexOf(x.severity) - SEVS.indexOf(y.severity) : 0)).slice(0, 24);
}
const KINDS: [string, string, string][] = [["identities", "principal", "principal_type"], ["credentials", "credential", "credential_type"], ["roles", "access_role", "role_type"], ["groups", "group", "group_type"], ["resources", "resource", "resource_type"]];
function search(q: Ask) {
  const word = q.get("q").trim().toLowerCase(); if (word.length < 2) return { objects: [], checks: [] };
  const objects = KINDS.flatMap(([l, kind, type]) => lists[l].rows.map((r) => ({ id: r.id, kind, type: r[type], name: r.display_name ?? r.name, platform: r.platform, identity_class: r.identity_class ?? null, owner_team: r.owner_team ?? null, connection_name: r.connection_name, score: r.score ?? null, band: r.band ?? null, native: r.native_id ?? r.name ?? "" }))).filter((o) => `${o.name}\n${o.native}`.toLowerCase().includes(word));
  const rank = (o: Row) => { const n = o.name.toLowerCase(); return [Number(n !== word), Number(!n.startsWith(word)), n.length, n, o.id]; };
  objects.sort((a, b) => { const x = rank(a), y = rank(b), i = x.findIndex((v, k) => v !== y[k]); return i < 0 ? 0 : x[i] < y[i] ? -1 : 1; });
  const checks = lists["posture/checks"].rows.filter((r) => `${r.rule_id}\n${r.rule_name}`.toLowerCase().includes(word)).map((r) => ({ id: r.rule_id, name: r.rule_name, severity: r.severity, platform: r.platform, open: r.failed })).filter((r) => r.open);
  return { objects: objects.slice(0, 12).map((o) => ({ ...o, native: undefined })), checks: checks.sort((a, b) => b.open - a.open || (a.id < b.id ? -1 : 1)).slice(0, 5) };
}
export const session = () => ({ id: "ses-example", ip: "127.0.0.1", user_agent: navigator.userAgent, created_at: iso(), last_seen_at: iso(), is_current: true });
export function findingFull(doc: Row): Row { return { ...doc, ...find("posture/findings", doc.id) }; }

async function read(path: string, q: Ask): Promise<any> {
  const [a, b, c] = path.split("/").slice(1).map(decodeURIComponent), two = `${a}/${b ?? ""}`;
  const trial = q.get("mode") === "trial", yes = () => true, list = (name: string, own = {}, always = {}, more: Row = {}) => page(pick(name, q, own, always), q, { ...more, counts: counts(name) });
  if (two === "me/sessions") return [session()];
  switch (path) {
    case "/me": { const u = me(), w = core.me.workspace; return { user: { ...core.me.user, ...u, capabilities: Object.keys(GRANTS).filter(may).sort(), password_changed_at: u.password_changed_at ?? null, must_change_password: false }, workspace: w }; }
    case "/settings": return core.settings;
    case "/meta": return core.meta;
    case "/example": return { state: "none", open: false, home: "" };
    case "/filters": return view("filters");
    case "/home": return home();
    case "/trends": return view("trends");
    case "/dashboard/overview": return view("inventory");
    case "/connections/names": return core.names.map((n: Row) => { const r = find("connections", n.id)!; return { ...n, display_name: r.display_name, status: r.status }; });
    case "/people": { const w = q.get("search").toLowerCase(); return lists.users.rows.filter((u) => u?.is_active && `${u.full_name} ${u.email}`.toLowerCase().includes(w)).map((u) => ({ email: u.email, full_name: u.full_name, role: u.role })); }
    case "/workspace": { const c = counts("users"), n = counts("connections"), g = lists["posture/checks"].rows; return { ...core.workspace, name: core.me.workspace.name, mfa_required: core.me.workspace.mfa_required, people: { ...core.workspace.people, total: c.total, active: c.active, admins: c.admins, second_step: c.second_step, password_only: c.active - c.second_step }, connections: { ...core.workspace.connections, paused: n.paused }, trusted: { known: lists.trusted.at.size, unknown: lists.trusted.more.unknown.length }, guardrails: { total: g.length, off: g.filter((r) => !r.enabled).length } }; }
    case "/posture/overview": { const p = view("posture", q.get("window") || "30d"); p.open = home().posture.open; p.total_findings = count("posture/findings", { status: "open" }); return p; }
    case "/posture/scans": return list("posture/scans");
    case "/posture/findings": return list("posture/findings", FINDING, { status: "open" });
    case "/posture/findings/causes": return { ...page(causes(pick("posture/findings", q, FINDING, { status: "open" }), q), q), counts: counts("posture/findings") };
    case "/posture/subjects": return list("posture/subjects", { rule_id: (r: Row, v: string) => within("posture/findings").some((f) => f.subject_id === r.id && f.rule_id === v && f.status === "open") });
    case "/posture/checks": return list("posture/checks");
    case "/plans": return list("plans", { mine: (r: Row, v: string) => ([r.created_by, r.assigned_to].includes(me().email) ? "true" : "false") === v, late: (r: Row, v: string) => String(late(r)) === v });
    case "/alerts": return page(pick(trial ? "alerts_trial" : "alerts", q, { assigned_to: mine, mode: yes, ...(trial && { status: yes }) }), q, { counts: counts("alerts") });
    case "/anomalies": case "/anomalies/identities": { const rows = pick(trial ? "anomalies_trial" : "anomalies", q, { principal_id: (r: Row, v: string) => r.principal_id === v, mode: yes, ...(trial && { status: yes }) }); return page(path === "/anomalies" ? rows : odd(rows), q, { counts: counts("anomalies") }); }
    case "/monitor": return view("monitor");
    case "/changes": return list("changes", touches(q));
    case "/changes/days": return changeDays(q);
    case "/changes/sets": return page(await changeSets(q), q);
    case "/audit": { const all = may("audit.all"); return { ...list("audit", { actor: (r: Row, v: string) => v.split(",").includes(r.actor_email), ...(!all && { search: () => true }) }), everyone: all, ...(!all && page(pick("audit", q).filter((r) => r.actor_email === me().email), q)) }; }
    case "/identities": { const x = list("identities"), k = q.get("identity_class"), of = (n: string): Row => view("counts", n), all = of("people"), rest = of("machines"); return { ...x, counts: k === "human" ? all : k ? rest : Object.fromEntries(Object.keys(rest).map((n) => [n, (all[n] ?? 0) + (rest[n] ?? 0)])) }; }
    case "/users": return list("users");
    case "/trusted": return { ...list("trusted"), unknown: lists.trusted.more.unknown };
    case "/exposure": return readLeaks(undefined, q);
    case "/repositories": return readRepositories(q, counts("repositories"));
    case "/reports": return { ...page(core.reports.data, q), kinds: core.reports.kinds };
    case "/activity": return activity(q);
    case "/activity/summary": return summary(q);
    case "/graph": return graph(q);
    case "/graph/paths": return { data: paths() };
    case "/search": return search(q);
  }
  if (two === "changes/sets") return changeSet(c, q);
  if (a === "incidents") return readIncidents(b, c, q, b ? {} : counts("incidents"));
  if (a === "exposure") return readLeaks(b, q);
  if (!b && lists[a]) return list(a);
  if (a === "identities") return { raw: (await file("raw")).raw[b] ?? null };
  if (a === "records") { const r = (await file("records")).records[b]; if (!r) throw missing("This object"); const { links, ...rec } = r; return c === "links" ? links : { ...rec, alerts: rec.alerts.map((x: Row) => ({ ...x, status: find("alerts", x.id)?.status ?? x.status })), plans: lists.plans.rows.filter((p) => p?.subject_id === b) }; }
  if (a === "alerts") { const x = (await file("alerts")).alerts[b]; if (!x) throw missing("This alert"); return { ...x, ...find("alerts", b) }; }
  if (a === "behaviour") { const g = (await file("genome")).genome[b]; if (!g) throw missing("This identity"); return { ...g, anomalies: g.anomalies.map((x: Row) => ({ ...x, ...find("anomalies", x.id) })) }; }
  if (two.startsWith("posture/findings")) { const f = (await file("findings")).findings[c]; if (!f) throw missing("This finding"); return findingFull(f); }
  if (two.startsWith("posture/checks")) { const g = (await file("guardrails")).guardrails[c]; if (!g) throw missing("This guardrail"); return { ...g, ...find("posture/checks", c), findings: g.findings.map((x: string) => find("posture/findings", x)).filter((x?: Row) => x?.status === "open") }; }
  if (a === "plans") { const p = work.plans[b]; if (!p) throw missing("This plan"); return planFull(p); }
  if (a === "investigations") { const i = work.investigations[b]; if (!i) throw missing("This investigation"); return i; }
  if (a === "connections") { if (!work.connections[b]) throw missing("This connection"); return c === "fixes" ? work.fixes[b] : { ...work.connections[b], ...find("connections", b), last_run: work.connections[b].last_run }; }
  throw new Refuse(404, "NOT_FOUND", "The example has no answer for this");
}
export function planFull(p: Row): Row {
  return { ...p, findings: p.findings.map((f: Row) => ({ ...f, status: find("posture/findings", f.id)?.status ?? f.status })), own: p.created_by === me().email, can_approve: p.status === "in_review" && may("approve") && !reviewed(p) };
}

// ── the door ────────────────────────────────────────────────────────────
const token = () => ({ token: "example", expires_in: 900 });
let key: Promise<string> | null = null;
/** The sign-in page seals the password for the server. Here the key is made in the browser and the password is not looked at. */
const sealing = () => (key ??= crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]).then(async (k) => btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.exportKey("raw", k.publicKey))))));

async function answer(method: string, address: string, body: any): Promise<any> {
  const u = new URL(address, location.origin), path = u.pathname.replace("/api/v1", "");
  if (path === "/auth/payload-key") return { public_key: await sealing() };
  if (path === "/refresh" && !keep.get().who) throw new Refuse(401, "NO_SESSION", "Please sign in");
  await (start ??= begin()); settle();
  if (path === "/login") { const e = String(body.email).trim().toLowerCase(); if (!lists.users.rows.some((x) => x?.email === e && x.is_active)) throw new Refuse(401, "INVALID_CREDENTIALS", "Nobody in the example has this email. Choose one of the people below."); state.who = e; keep.set(state); return token(); }
  if (path === "/refresh") { state.who ||= keep.get().who; return token(); }
  if (path === "/logout") { state.who = ""; keep.set(state); return {}; }
  if (!state.who) throw new Refuse(401, "NO_SESSION", "Please sign in");
  if (method === "GET") return read(path, asks(u.searchParams));
  const at = now(), out = await act(method, path, body);
  if (path !== "/fixes/preview" && path !== "/alerts/seen") { state.done.push({ method, path, body, at, who: state.who }); keep.set(state); }
  return out;
}
export async function reply(method: string, address: string, body?: unknown, signal?: AbortSignal): Promise<Response> {
  const json = (status: number, v: Row) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });
  const saved = /\/reports\/([^/]+)\/file$/.exec(address);
  try {
    if (saved) { await (start ??= begin()); const r = core.reports.data.find((x: Row) => x.id === saved[1]); if (!r) throw missing("This report"); const f = await fetch(`/example/reports/${r.kind}.${r.format}`); return new Response(await f.blob(), { headers: { "Content-Disposition": `attachment; filename="${r.title.replace(/[^\w .-]/g, "")}.${r.format}"` } }); }
    const data = structuredClone(await answer(method, address, body)); // what a page gets is its own, as over a network
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    return json(200, { success: true, message: "OK", data });
  } catch (e) {
    if (e instanceof Refuse) return json(e.status, { success: false, message: e.message, error: e.code, data: e.data });
    throw e;
  }
}
