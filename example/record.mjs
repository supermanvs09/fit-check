/**
 * Records the example company from a running backend, so that the dashboard can show it without one.
 *   nhi migrate && nhi demo && nhi serve
 *   API=http://127.0.0.1:8080 EXAMPLE_PASSWORD=... node example/record.mjs
 * Every filter and every order is recorded as the list of rows the server answered with. The browser only combines
 * those lists, so a filter here gives exactly what the server would give.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const API = `${process.env.API ?? "http://127.0.0.1:8080"}/api/v1`, OUT = join(dirname(fileURLToPath(import.meta.url)), "public/example"), who = process.env.EXAMPLE_USER ?? "elena.rossi@aster.example", slug = process.env.EXAMPLE_WORKSPACE ?? "aster";
let token = "";
async function ask(method, path, body) {
  for (let i = 0; ; i++) {
    const r = await fetch(API + path, { method, headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) }, body: body && JSON.stringify(body) });
    if (r.status === 429 && i < 30) { await new Promise((ok) => setTimeout(ok, 1000)); continue; }
    if (path.endsWith("/file")) return Buffer.from(await r.arrayBuffer());
    const a = await r.json();
    if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${a.message}`);
    return a.data;
  }
}
const get = (path, q = {}) => { const s = new URLSearchParams(Object.entries(q).filter(([, v]) => v !== undefined)).toString(); return ask("GET", path + (s ? `?${s}` : "")); };
/** Runs many requests, twelve at a time, and keeps their order. */
async function many(list, fn) { const out = Array(list.length); let i = 0; await Promise.all(Array.from({ length: 12 }, async () => { while (i < list.length) { const k = i++; out[k] = await fn(list[k], k); } })); return out; }
async function pages(path, q = {}) {
  const first = await get(path, { ...q, page: 1, page_size: 100 }), n = first.pagination.total_pages;
  const rest = await many(Array.from({ length: Math.max(0, n - 1) }, (_, i) => i + 2), (page) => get(path, { ...q, page, page_size: 100 }));
  return { rows: [first, ...rest].flatMap((x) => x.data).map((r) => (path === "/incidents/accounts" ? { key: `${r.platform}/${r.name.toLowerCase()}`, ...r } : r)), counts: first.counts, more: Object.fromEntries(Object.entries(first).filter(([k]) => !["data", "counts", "pagination"].includes(k))) };
}
const save = (name, data) => { const s = JSON.stringify(data); writeFileSync(join(OUT, `${name}.json`), s); console.log(name.padEnd(12), `${Math.round(s.length / 1024)} KB`); };

mkdirSync(OUT, { recursive: true });
token = (await ask("POST", "/login", { email: who, password: process.env.EXAMPLE_PASSWORD, slug })).token;
await ask("PUT", "/settings", { selected_platforms: [], selected_connection_ids: [] });
const made = new Date().toISOString(), meta = await get("/meta"), f = await get("/filters"), names = await get("/connections/names"), people = await get("/people");

const t = (l) => l.map((x) => x.type ?? x.class), yes = ["true", "false"], bands = ["healthy", "fair", "poor", "critical"], sevs = ["critical", "high", "medium", "low"], conn = names.map((c) => c.id), platforms = meta.platforms.map((p) => p.key);
const pillars = meta.pillars.map((p) => p.code), topics = meta.categories.map((c) => c.code), codes = ["github", "gitlab", "bitbucket", "azure_devops", "codecommit"];
const who_ = ["app", "user"], raised = (await get("/alerts", { page_size: 1 })).counts.rules.concat((await get("/alerts", { mode: "trial", page_size: 1 })).counts.rules).map((r) => r.id).filter((x, i, l) => l.indexOf(x) === i), odd = ["new_app", "new_action", "new_network", "new_country", "new_device", "new_method", "unusual_hour", "volume", "errors", "new_resource", "other"];
const works = ["live", "dead", "unknown", "unchecked"], lanes = ["likely", "unsure", "repeated", "noise", "unlikely", "hidden"], detected = ["active_directory", "entra", "okta", "ping", "aws", "kubernetes", "github"], leakViews = ["review", "confirmed", "fixed", "dismissed", "filtered"];
const stages = ["reconnaissance", "resource_development", "initial_access", "execution", "persistence", "privilege_escalation", "defense_evasion", "credential_access", "discovery", "lateral_movement", "collection", "command_and_control", "exfiltration", "impact"];
/** id: what names a row. all: the queries that together give every row. sets: the filters. sorts: the orders, the first is the usual one. */
const LISTS = {
  identities: { id: "id", sets: { identity_class: ["human", "non_human"], principal_type: t(f.principal_types), is_privileged: yes, owner_team: [...new Set([...t(f.owner_teams), ...t(f.people_teams)])], band: bands, idle_days: ["30", "90", "180", "365"], environment: t(f.environments), has_owner: yes, has_findings: yes, status: ["active", "disabled"], new_days: ["7", "30", "90"], region: t(f.regions), mfa: yes, ever_used: yes, connection_id: conn }, sorts: ["last_active_at", "score asc", "display_name asc", "first_seen", "last_active_at asc"] },
  credentials: { id: "id", sets: { credential_type: t(f.credential_types), secret_store: t(f.secret_stores), band: bands, expires_within_days: ["7", "30", "90"], older_than_days: ["90", "180", "365"], unused_days: ["30", "90", "365"], expired: yes, is_exposed: yes, is_plaintext: yes, status: t(f.credential_statuses), has_owner: yes, connection_id: conn }, sorts: ["score asc", "expires_at asc", "created_at_source asc", "last_used_at", "display_name asc"] },
  roles: { id: "id", sets: { role_type: t(f.role_types), is_admin: yes, has_holders: yes, has_findings: yes, connection_id: conn }, sorts: ["holders", "display_name asc", "holders asc"] },
  groups: { id: "id", sets: { has_roles: yes, has_members: yes, connection_id: conn }, sorts: ["members", "roles", "display_name asc"] },
  resources: { id: "id", sets: { resource_type: t(f.resource_types), sensitivity: ["public", "internal", "confidential", "restricted"], is_public: yes, owner_team: t(f.resource_teams), has_owner: yes, is_reached: yes, connection_id: conn }, sorts: ["sensitivity", "reached_by", "display_name asc"] },
  changes: { id: "id", sets: { effect: ["more", "less", "object", "care"], change_type: ["created", "modified", "deleted"], object_class: ["principal", "credential", "access_role", "directory_group", "role_assignment", "entitlement", "binding", "resource"], days: ["1", "7", "30", "90"], connection_id: conn } },
  "posture/checks": { id: "rule_id", sets: { state: ["failing", "passing", "no_data", "off"], severity: sevs, pillar: pillars, category: topics, framework: ["CIS AWS", "CIS Controls", "CIS Kubernetes", "ISO 27001", "NIST 800-53", "OWASP", "PCI DSS 4", "SOC 2"] }, sorts: ["severity", "failed"] },
  "posture/findings": { id: "id", all: [{ status: "open" }, { status: "suppressed" }, { status: "accepted" }, { status: "resolved" }], sets: { severity: sevs, pillar: pillars, category: topics, owner_team: t(f.owner_teams), has_plan: yes, one_click: yes, subject_type: Object.keys(meta.subject_types), connection_id: conn }, sorts: ["risk", "first_seen", "first_seen asc", "subject asc", "resolved_at"] },
  "posture/subjects": { id: "id", sets: { band: bands, subject_type: Object.keys(meta.subject_types), owner_team: t(f.owner_teams), pillar: pillars, connection_id: conn }, sorts: ["score asc", "score desc", "change asc", "checks_failed desc", "display_name asc"] },
  "posture/scans": { id: "scan_id", sets: {} },
  plans: { id: "id", sets: { status: ["draft", "in_review", "approved", "rejected", "applied", "verified", "not_fixed", "cancelled", "undone"], risk_level: ["low", "medium", "high"], way: ["guided", "one_click"], late: ["true"], mine: ["true"] } },
  alerts: { id: "id", sets: { status: ["open", "acknowledged", "closed"], severity: sevs, kind: ["critical_finding", "exposed_secret", "anomaly", "activity", "score_drop", "expiring", "sync_failed"], about: who_, rule_id: raised } },
  alerts_trial: { id: "id", path: "/alerts", only: { mode: "trial" }, sets: { severity: sevs, kind: ["anomaly", "activity"], about: who_, rule_id: raised } },
  anomalies: { id: "id", sets: { status: ["new", "suspicious", "expected", "closed"], severity: sevs, kind: odd, about: who_ } },
  anomalies_trial: { id: "id", path: "/anomalies", only: { mode: "trial" }, sets: { severity: sevs, kind: odd, about: who_ } },
  behaviour: { id: "id", sets: { status: ["ready", "trial", "learning", "stale"], has_anomalies: yes, about: who_ } },
  exposure: { id: "id", all: leakViews.map((view) => ({ view })), sets: { verification: works, lane: lanes, severity: sevs, code_host: codes } },
  exposure_history: { id: "id", path: "/exposure", all: leakViews.map((view) => ({ view, history: true })), sets: { verification: works, severity: sevs, code_host: codes } },
  repositories: { id: "id", sets: { code_host: codes, history: ["none", "queued", "running", "done", "failed"] } },
  incidents: { id: "id", all: ["open", "resolved", "minor"].map((view) => ({ view })), sets: { priority: ["P1", "P2", "P3", "P4"], platform: detected } },
  incident_accounts: { id: "key", path: "/incidents/accounts", only: { view: "open" }, sets: { platform: detected } },
  incident_accounts_all: { id: "key", path: "/incidents/accounts", only: { view: "all" }, sets: { platform: detected } },
  incident_critical: { id: "id", path: "/incidents/critical", only: { days: 365 }, sets: { platform: detected, stage: stages, days: ["1", "7", "30", "90", "365"] } },
  incident_rules: { id: "id", path: "/incidents/rules", only: { status: "all" }, sets: { status: ["open", "resolved", "accepted", "paused"], severity: sevs, platform: detected, identity_class: ["HI", "NHI"], incident: ["with", "without"], days: ["1", "7", "30"] } },
  connections: { id: "id", sets: { platform: platforms, status: ["active", "bad", "degraded", "suspended"] } },
  users: { id: "id", sets: { role: ["admin", "operator", "analyst", "viewer"], state: ["active", "off", "locked"] } },
  trusted: { id: "scope_id", sets: { platform: platforms, scope_type: ["own", "vendor", "partner", "external"] } },
  audit: { id: "id", sets: { outcome: ["success", "failure"], days: ["1", "7", "30", "90"], area: ["workspace", "user", "connection", "trusted", "check", "plan", "finding", "report", "record", "case", "anomaly", "alert", "leak", "incident", "triggered", "auth", "account", "example"] } },
};
const order = (s) => { const [by, way] = s.split(" "); return { sort_by: by, sort_order: way }; };
const lists = {};
for (const [name, l] of Object.entries(LISTS)) {
  const path = l.path ?? `/${name}`, every = l.all ?? [l.only ?? {}], got = await many(every, (q) => pages(path, q)), rows = got.flatMap((x) => x.rows), at = new Map(rows.map((r, i) => [String(r[l.id]), i])), where = (x) => x.map((r) => at.get(String(r[l.id]))).filter((i) => i !== undefined);
  const sets = {}, order_ = {};
  const jobs = Object.entries(l.sets).flatMap(([k, vs]) => vs.map((v) => [k, v]));
  await many(jobs, async ([k, v]) => { const x = (await many(every, (q) => pages(path, { ...q, [k]: v }))).flatMap((p) => p.rows); (sets[k] ??= {})[v] = where(x).sort((a, b) => a - b); });
  if (l.all) { const [k] = Object.keys(l.all[0]); sets[k] = Object.fromEntries(l.all.map((q, i) => [q[k], where(got[i].rows)])); }
  order_[""] = where((await many(every, (q) => pages(path, q))).flatMap((p) => p.rows)); // the order nobody chose
  await many([...(l.sorts ?? [])], async (s) => { order_[s] = where((await many(every, (q) => pages(path, { ...q, ...order(s) }))).flatMap((p) => p.rows)); });
  lists[name] = { id: l.id, rows, sets, orders: order_, more: got[0].more };
}

// what the pages show for one platform or connection
const views = {}, twice = platforms.filter((p) => names.filter((c) => c.platform === p).length > 1);
for (const [key, sel] of [["", {}], ...twice.map((p) => [`p:${p}`, { selected_platforms: [p] }]), ...conn.map((c) => [`c:${c}`, { selected_connection_ids: [c] }])]) {
  await ask("PUT", "/settings", { selected_platforms: [], selected_connection_ids: [], ...sel });
  const monitor = await get("/monitor", { days: 30 }), [home, inventory, trends, filters, graph, paths, p7, p30, p90] = await Promise.all([get("/home"), get("/dashboard/overview"), get("/trends"), get("/filters"), get("/graph"), get("/graph/paths"), ...["7d", "30d", "90d"].map((window) => get("/posture/overview", { window }))]);
  const counts = {}, scope = {};
  await many(Object.entries(LISTS), async ([name, l]) => {
    const every = l.all ?? [l.only ?? {}], got = await many(every, (q) => pages(l.path ?? `/${name}`, q)), at = new Map(lists[name].rows.map((r, i) => [String(r[l.id]), i]));
    counts[name] = got[0].counts; if (key) scope[name] = got.flatMap((x) => x.rows).map((r) => at.get(String(r[l.id]))).filter((i) => i !== undefined);
  });
  counts.people = (await get("/identities", { identity_class: "human", page_size: 1 })).counts; counts.machines = (await get("/identities", { identity_class: "non_human", page_size: 1 })).counts;
  views[key] = { monitor, home, inventory, trends, filters, graph, paths: paths.data, posture: { "7d": p7, "30d": p30, "90d": p90 }, counts, ...(key && { scope }) };
}
await ask("PUT", "/settings", { selected_platforms: [], selected_connection_ids: [] });
save("views", { made, views });

// everything that opens on its own
const L = (k) => lists[k].rows, by = async (rows, fn) => Object.fromEntries((await many(rows, async (r) => [r, await fn(r)])));
const recs = [...new Set(["identities", "credentials", "roles", "groups", "resources"].flatMap((k) => L(k).map((r) => r.id)))];
save("records", { made, records: await by(recs, async (id) => ({ ...(await get(`/records/${id}`)), links: await get(`/records/${id}/links`) })) });
save("raw", { made, raw: await by(L("identities").map((r) => r.id), async (id) => (await get(`/identities/${id}`)).raw) });
const links = await many(recs, (id) => get("/graph", { focus: id, depth: 1 })), nodes = {}, edges = {};
for (const g of links) { for (const n of g.nodes) nodes[n.id] = { ...n, depth: 0, more: 0 }; for (const e of g.edges) edges[e.from + e.to + e.relation] = e; }
save("graph", { made, nodes, edges: Object.values(edges) });
save("findings", { made, findings: await by(L("posture/findings").map((r) => r.id), (id) => get(`/posture/findings/${id}`)) });
save("guardrails", { made, guardrails: await by(L("posture/checks").map((r) => r.rule_id), async (id) => { const x = await get(`/posture/checks/${encodeURIComponent(id)}`); return { ...x, findings: x.findings.map((y) => y.id) }; }) });
save("leaks", { made, leaks: await by([...L("exposure"), ...L("exposure_history")].map((r) => r.id), (id) => get(`/exposure/${id}`)) });
save("incidents", { made, incidents: await by(L("incidents").map((r) => r.id), (id) => get(`/incidents/${id}`)), rules: await by(L("incident_rules").map((r) => r.id), (id) => get(`/incidents/rules/${encodeURIComponent(id)}`)) });
const people_ = [...new Set([...L("identities").filter((r) => r.identity_class !== "human").map((r) => r.id), ...L("behaviour").map((r) => r.id)])];
save("alerts", { made, alerts: await by([...L("alerts"), ...L("alerts_trial")].map((r) => r.id), (id) => get(`/alerts/${encodeURIComponent(id)}`)) });
save("genome", { made, genome: await by(people_, (id) => get(`/behaviour/${id}`)) });
const preview = {};
await many(L("posture/findings").filter((r) => r.status === "open").map((r) => r.id), async (id) => {
  const one = async (choices) => { const x = await ask("POST", "/fixes/preview", { finding_ids: [id], ...(choices && { choices }) }); return (Array.isArray(x) ? x : x.fixes ?? x.data)[0]; };
  const x = await one(); preview[id] = x;
  if (x?.choices?.length > 1) x.other = Object.fromEntries(await many(x.choices, async (c) => [c.id, (await one({ [id]: c.id })).act]));
});
const full = await by(conn, (id) => get(`/connections/${id}`)), runs = Object.values(full).flatMap((c) => c.runs.filter((r) => r.changes).map((r) => r.id)), place = new Map(L("changes").map((r, i) => [r.id, i]));
lists.changes.sets.sync_run_id = await by(runs, async (id) => (await pages("/changes", { sync_run_id: id })).rows.map((r) => place.get(r.id)).filter((i) => i !== undefined));
save("lists", { made, lists });
save("changes", { made, sets: await many((await pages("/changes/sets", { days: 3650 })).rows, (r) => get(`/changes/sets/${r.id}`)) });
save("work", { made, preview, plans: await by(L("plans").map((r) => r.id), (id) => get(`/plans/${id}`)), connections: full, fixes: await by(conn, (id) => get(`/connections/${id}/fixes`)) });

// threat investigation: everything about each case, and each of its events with its record
const cases = {}, logs = {}, part = async (path, k, q = {}) => { const out = []; for (;;) { const x = await get(path, { ...q, limit: 500, offset: out.length }); out.push(...x[k]); if (!x[k].length || out.length >= x.total) return { ...x, [k]: out }; } };
for (const row of (await get("/assessment/cases")).cases) {
  const at = `/assessment/cases/${row.id}`, ids = (await part(`${at}/findings`, "findings", { status: "all" })).findings.map((f) => f.id), rows = (await part(`${at}/events`, "rows")).rows;
  cases[row.id] = { row, summary: await get(`${at}/summary`), analysis: await get(`${at}/analysis`), settings: await get(`${at}/settings`), admins: (await get(`${at}/admins`)).admins, identities: (await get(`${at}/identities`)).identities, files: await part(`${at}/files`, "rows"),
    findings: await by(ids, async (id) => ({ ...(await get(`${at}/findings/${id}`)), evidence: (await part(`${at}/events`, "rows", { finding: id })).rows.map((e) => e.event_id) })) };
  logs[row.id] = await many(rows, async (e) => ({ ...e, more: await get(`${at}/events/${encodeURIComponent(e.event_id)}`) }));
}
save("cases", { made, cases });
save("case-events", { made, events: logs });

// one file of each kind and format, so that a report made here can be opened
const reports = await get("/reports"), files = {};
for (const k of reports.kinds) for (const format of k.formats) { const r = await ask("POST", "/reports", { kind: k.key, format, title: k.name }), b = await ask("GET", `/reports/${r.id}/file`); mkdirSync(join(OUT, "reports"), { recursive: true }); writeFileSync(join(OUT, "reports", `${k.key}.${format}`), b); files[`${k.key}.${format}`] = { ...r, size: b.length }; await ask("DELETE", `/reports/${r.id}`); }
save("core", { made, me: await get("/me"), settings: await get("/settings"), workspace: await get("/workspace"), meta, names, people, reports: { ...reports, files } });

// the calls: a table of what was called by whom, and for each call its time, its row in that table and its address
const calls = [], end = Date.parse(made), days = Array.from({ length: 41 }, (_, i) => i);
for (const day of await many(days, async (d) => { const from = end - (d + 1) * 864e5, half = 432e5; return (await many([0, 1], (h) => pages("/activity", { from: new Date(from + h * half).toISOString(), to: new Date(from + (h + 1) * half).toISOString() }))).flatMap((x) => x.rows); })) calls.push(...day);
const seen = new Set(), kinds = [], kind = new Map(), ips = [], ip = new Map(), when = [], what = [], from = [], idx = (map, list, key, v) => { let i = map.get(key); if (i === undefined) { map.set(key, (i = list.length)); list.push(v); } return i; };
calls.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
for (const e of calls) { if (seen.has(e.id)) continue; seen.add(e.id); const { id, at, ip: address, ...rest } = e; when.push(Math.round((end - Date.parse(at)) / 1000)); what.push(idx(kind, kinds, JSON.stringify(rest), rest)); from.push(idx(ip, ips, address, address)); }
for (let i = when.length - 1; i > 0; i--) when[i] -= when[i - 1]; // steps are shorter than times
save("activity", { made, kinds, ips, when: when.join(), what: what.join(), from: from.join() });
console.log(`${when.length} calls, ${recs.length} records`);
