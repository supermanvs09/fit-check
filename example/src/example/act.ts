/* eslint-disable @typescript-eslint/no-explicit-any -- see store.ts */
/** What people do in the example. It follows the same rules as the server, on rows in this tab. */
import { audit, findingFull, id, iso, may, me, now, planFull, planRow } from "./index";
import { choose } from "./calls";
import { add, band, core, drop, file, find, lists, mark, missing, Refuse, views, work, type Row } from "./store";

const bad = (m: string) => new Refuse(400, "BAD_REQUEST", m), no = (code: string, m: string) => new Refuse(409, code, m);
const need = (c: string) => { if (!may(c)) throw new Refuse(403, "FORBIDDEN", "Your role does not allow this. Ask an administrator."); };
const EXAMPLE = no("EXAMPLE_DATA", "This is example data. There is no real platform behind it, so there is nothing to read.");
const RISK = ["low", "medium", "high"], short = (s: string) => (s.length > 255 ? `${s.slice(0, 254)}…` : s), low = (s: string) => s[0].toLowerCase() + s.slice(1);

export async function act(method: string, path: string, b: any): Promise<any> {
  const [x, y, z] = path.split("/").slice(1).map(decodeURIComponent), call = `${method} ${path}`, body = b ?? {};
  switch (call) {
    case "PUT /settings": { const s = core.settings.settings, p = body.selected_platforms ?? [], c = body.selected_connection_ids ?? []; s.platforms = { selected: p, is_default: !p.length }; s.connections = { selected: c, is_default: !c.length }; return core.settings; }
    case "PATCH /workspace": { need("users"); const w = core.me.workspace, d: Row = {}; if (typeof body.name === "string") { if (!body.name.trim()) throw bad("A workspace needs a name"); d.name = { from: w.name, to: body.name.trim() }; w.name = body.name.trim(); } if (typeof body.mfa_required === "boolean") { d.mfa_required = { from: w.mfa_required, to: body.mfa_required }; w.mfa_required = body.mfa_required; } audit("workspace.changed", "workspace", core.workspace.id, w.name, d); return {}; }
    case "POST /alerts/seen": return {};
    case "POST /alerts/actions": { need("write"); for (const i of body.ids) { const a = find("alerts", i); if (!a) continue; const who = me().email; if (body.action === "acknowledge") Object.assign(a, { status: "acknowledged", closed_by: null, closed_at: null, assigned_to: a.assigned_to ?? who }); else if (body.action === "close") Object.assign(a, { status: "closed", closed_by: who, closed_at: iso() }); else if (body.action === "reopen") Object.assign(a, { status: "open", closed_by: null, closed_at: null }); else a.assigned_to = body.assigned_to || null; mark("alerts", i, "status", a.status); audit(`alert.${({ acknowledge: "acknowledged", close: "closed", reopen: "reopened", assign: "assigned" } as Record<string, string>)[body.action]}`, "alert", i, a.title); } return { changed: body.ids.length }; }
    case "POST /anomalies/actions": { need("write"); for (const i of body.ids) { const a = find("anomalies", i); if (!a) continue; Object.assign(a, { status: body.action, note: body.note ?? "", decided_by: body.action === "new" ? null : me().email, decided_at: body.action === "new" ? null : iso() }); mark("anomalies", i, "status", body.action); const g = find("behaviour", a.principal_id); if (g) { g.anomalies = lists.anomalies.rows.filter((r) => r.principal_id === a.principal_id && r.status !== "expected").length; mark("behaviour", g.id, "has_anomalies", String(g.anomalies > 0)); } audit(`anomaly.${body.action === "new" ? "undecided" : body.action}`, "anomaly", i, a.title, body.note ? { note: body.note } : null); } return { changed: body.ids.length }; }
    case "POST /exposure/actions": { need("exposure"); if (["false_alarm", "accepted"].includes(body.action) && !body.note?.trim()) throw bad("Write down why, so that nobody has to look at it again"); for (const i of body.ids) { const l = find("exposure", i); if (!l) continue; const a = body.action, un = a === "undecided"; Object.assign(l, { decision: un ? null : a === "fixed" ? "real" : a, decision_note: body.note || null, decided_by: un ? null : me().email, decided_at: un ? null : iso(), ...(a === "fixed" ? { detection_status: "remediated", remediated_at: iso() } : un ? { detection_status: "active", remediated_at: null } : {}) }); mark("exposure", i, "view", l.detection_status !== "active" ? "fixed" : !l.decision ? "review" : l.decision === "real" ? "confirmed" : "dismissed"); audit(`leak.${a}`, "secret_finding", i, `${l.repository_path} ${l.file_path}`, { note: body.note }); } return { changed: body.ids.length }; }
    case "POST /posture/findings/actions": return onFindings(body);
    case "POST /posture/scan": { need("operate"); const at = iso(), s = { ...lists["posture/scans"].rows[0], scan_id: id("scn"), started_at: at, completed_at: at, new_findings: 0, resolved_findings: 0, requested_by: me().email, duration_seconds: 1 }; add("posture/scans", s); for (const v of Object.values(views)) { v.home.posture.computed_at = at; for (const w of Object.values<Row>(v.posture)) { w.computed_at = at; w.last_scan = { ...w.last_scan, ...s }; } } audit("scan.run", "scan", s.scan_id, ""); return { new_findings: 0, resolved_findings: 0 }; }
    case "POST /fixes/preview": return { fixes: body.finding_ids.map((i: string) => preview(i, body.choices?.[i])) };
    case "POST /plans": return addPlans(body);
    case "POST /investigations": return openCase(body);
    case "POST /reports": { need("export"); const k = core.reports.kinds.find((r: Row) => r.key === body.kind), f = core.reports.files[`${body.kind}.${body.format}`]; if (!k || !f) throw bad("There is no such report"); const r = { id: id("rep"), kind: body.kind, title: body.title || k.name, platform: "all", format: body.format, row_count: core.reports.data.find((d: Row) => d.kind === body.kind)?.row_count ?? 0, size: f.size, created_by: me().email, created_at: iso() }; core.reports.data.unshift(r); audit("report.created", "report", r.id, r.title); return r; }
    case "PUT /trusted": { need("policies"); if (!body.scope_id?.trim() || !body.scope_name?.trim()) throw bad("The account and its name are needed"); const u = lists.trusted.more.unknown.find((k: Row) => k.scope_id === body.scope_id), old = find("trusted", body.scope_id), r = { ...old, ...body, enabled: true, updated_at: iso(), used_by: old?.used_by ?? u?.used_by ?? 0 }; if (old) Object.assign(old, r); else add("trusted", r, { platform: r.platform }); mark("trusted", r.scope_id, "scope_type", r.scope_type); lists.trusted.more.unknown = lists.trusted.more.unknown.filter((k: Row) => k !== u); audit("trusted.saved", "trusted", r.scope_id, r.scope_name); return r; }
    case "POST /users": { need("users"); const e = String(body.email).trim().toLowerCase(); if (lists.users.rows.some((u) => u?.email === e)) throw no("USER_EXISTS", "Somebody with this email is here already"); const u = { id: id("usr"), email: e, full_name: body.full_name ?? "", role: body.role, auth_method: body.auth_method, is_active: true, mfa_enabled: false, created_at: iso(), created_by: me().email, last_login_at: null, last_login_ip: null, is_locked: null, sessions: 0 }; add("users", u, { role: u.role, state: "active" }); core.people_[e] = u.id; audit("user.created", "user", u.id, e, { role: u.role }); return u; }
    case "POST /me/password": me().password_changed_at = iso(); audit("account.password_changed", "user", me().id, me().email); return {};
    case "POST /me/mfa/start": { const raw = crypto.getRandomValues(new Uint8Array(20)), a = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"; let bits = "", secret = ""; for (const n of raw) bits += n.toString(2).padStart(8, "0"); for (let i = 0; i < 160; i += 5) secret += a[parseInt(bits.slice(i, i + 5), 2)]; pending = raw; return { secret, otpauth_url: `otpauth://totp/${encodeURIComponent(`Deep Algorithms example:${me().email}`)}?secret=${secret}&issuer=${encodeURIComponent("Deep Algorithms example")}` }; }
    case "POST /me/mfa/confirm": { if (pending && !(await fits(pending, String(body.code)))) throw new Refuse(400, "MFA_INVALID", "This code is not right. Codes change every 30 seconds."); me().mfa_enabled = true; pending = null; audit("account.mfa_on", "user", me().id, me().email); return { recovery_codes: Array.from({ length: 10 }, () => { const r = Array.from(crypto.getRandomValues(new Uint8Array(4)), (n) => n.toString(16).padStart(2, "0")).join(""); return `${r.slice(0, 4)}-${r.slice(4)}`; }) }; }
    case "POST /me/mfa/stop": me().mfa_enabled = false; audit("account.mfa_off", "user", me().id, me().email); return {};
    case "POST /connections/check": case "POST /connections": need("integrations"); throw no("EXAMPLE_DATA", "This is example data, without a server. A real platform is connected in the real dashboard.");
    case "POST /example": case "DELETE /example": throw EXAMPLE;
  }
  if (x === "me") return {};
  if (x === "users" && method === "PATCH") {
    need("users"); const u = find("users", y); if (!u) throw missing("This person");
    const left = lists.users.rows.filter((r) => r?.is_active && r.role === "admin" && r.id !== u.id).length;
    if (!left && u.role === "admin" && ((body.role && body.role !== "admin") || body.is_active === false)) throw no("LAST_ADMIN", "A workspace needs at least one administrator");
    for (const k of ["full_name", "role", "is_active", "mfa_enabled"]) if (k in body) u[k] = body[k];
    if (body.unlock) u.is_locked = false; if (body.reset_mfa) u.mfa_enabled = false; if (body.password || body.sign_out || body.is_active === false) u.sessions = 0;
    mark("users", y, "role", u.role); mark("users", y, "state", u.is_active ? "active" : "off"); audit("user.changed", "user", u.id, u.email, Object.fromEntries(Object.entries(body).filter(([k]) => k !== "password"))); return u;
  }
  if (x === "records" && z === "owner") {
    need("write"); const r = (await file("records")).records[y]; if (!r) throw missing("This object"); const team = body.owner_team || null;
    Object.assign(r.head, { owner_team: team, owner_contact: body.owner_contact || null });
    for (const l of ["identities", "credentials", "resources", "posture/subjects"]) { const row = find(l, y); if (row) { row.owner_team = team; if ("owner_contact" in row) row.owner_contact = body.owner_contact || null; mark(l, y, "owner_team", team); if (lists[l].sets.has_owner) mark(l, y, "has_owner", String(Boolean(team))); } }
    audit("record.owner_changed", "record", y, r.name, { owner_team: team }); return {};
  }
  if (path.startsWith("/posture/checks/")) { need("policies"); const r = find("posture/checks", z); if (!r) throw missing("This guardrail"); if (body.enabled === false && !body.reason?.trim()) throw bad("Write down why, so that the next person understands it"); r.enabled = body.enabled; mark("posture/checks", z, "state", !r.enabled ? "off" : r.failed ? "failing" : r.evaluated ? "passing" : "no_data"); (await file("guardrails")).guardrails[z].updated_by = me().email; audit(r.enabled ? "check.enabled" : "check.disabled", "check", z, r.rule_name, body.reason ? { reason: body.reason } : null); return r; }
  if (x === "plans" && z === "actions") return onPlan(y, body);
  if (x === "investigations") return onCase(method, y, z, body);
  if (x === "trusted") { need("policies"); const r = find("trusted", z); if (!r) throw missing("This account"); if (r.used_by) lists.trusted.more.unknown.push({ platform: r.platform, scope_id: r.scope_id, used_by: r.used_by, last_used_at: null, of: r.used_by, identities: [] }); drop("trusted", z); audit("trusted.removed", "trusted", z, r.scope_name); return {}; }
  if (x === "reports") { const r = core.reports.data.find((d: Row) => d.id === y); core.reports.data = core.reports.data.filter((d: Row) => d !== r); audit("report.deleted", "report", y, r?.title ?? ""); return {}; }
  if (x === "repositories") { need("exposure"); const r = find("repositories", y); if (!r) throw missing("This repository"); Object.assign(r, { history_status: "requested", history_at: iso(), history_by: me().email }); return r; }
  if (x === "connections") return onConnection(method, y, z, path, body);
  throw new Refuse(409, "EXAMPLE_DATA", "This is not part of the example");
}

let pending: Uint8Array<ArrayBuffer> | null = null;
/** Six digits from the time, as an authenticator app makes them (RFC 6238). */
async function fits(secret: Uint8Array<ArrayBuffer>, code: string): Promise<boolean> {
  const key = await crypto.subtle.importKey("raw", secret, { name: "HMAC", hash: "SHA-1" }, false, ["sign"]), t = Math.floor(now() / 30_000);
  for (const step of [t - 1, t, t + 1]) { const m = new DataView(new ArrayBuffer(8)); m.setUint32(4, step); const h = new DataView(await crypto.subtle.sign("HMAC", key, m)), o = h.getUint8(19) & 15; if (String((h.getUint32(o) & 0x7fffffff) % 1_000_000).padStart(6, "0") === code) return true; }
  return false;
}

async function onFindings(b: Row) {
  need("write"); const to = ({ accept: "accepted", pause: "suppressed", reopen: "open" } as Record<string, string>)[b.action], docs = (await file("findings")).findings; let n = 0;
  if (["accept", "pause"].includes(b.action) && !b.reason?.trim()) throw bad("Write down why, so that the next person understands it");
  for (const i of b.ids) {
    const f = find("posture/findings", i), d = docs[i]; if (!f || (to && (f.status === "resolved" || f.status === to))) continue; n++;
    if (to) {
      d.history.unshift({ id: now() + n, old_status: f.status, new_status: to, changed_by: me().email, reason: b.reason || null, created_at: iso() });
      Object.assign(f, { status: to, accepted_reason: to === "accepted" ? b.reason : null, suppressed_until: to === "suppressed" ? b.until : null }); d.notes = to === "suppressed" ? b.reason : null; mark("posture/findings", i, "status", to);
      const r = find("posture/checks", f.rule_id); if (r) { const open = to === "open"; r.failed += open ? 1 : -1; r.accepted += open ? -1 : 1; if (r.enabled) mark("posture/checks", f.rule_id, "state", r.failed ? "failing" : "passing"); }
      if (to !== "open") for (const a of lists.alerts.rows) if (a.ref_type === "finding" && a.ref_id === i && a.status !== "closed") { Object.assign(a, { status: "closed", closed_by: me().email, closed_at: iso() }); mark("alerts", a.id, "status", "closed"); }
    } else if (b.action === "assign") f.assigned_to = b.assigned_to || null; else d.notes = b.reason || null;
    audit(`finding.${({ accept: "accepted", pause: "paused", reopen: "reopened", assign: "assigned", note: "noted" } as Record<string, string>)[b.action]}`, "finding", i, d.title ?? f.rule_name, { ...(b.reason && { reason: b.reason }), ...(b.assigned_to && { assigned_to: b.assigned_to }) });
  }
  if (!n && !to) throw missing("These findings"); return { changed: n };
}

function preview(i: string, choice?: string): Row {
  const p = structuredClone(work.preview[i]), f = find("posture/findings", i); if (!p || !f) return { finding_id: i, state: "closed", why: "This finding is not open any more", rule_name: f?.rule_name ?? "", subject_name: f?.subject_name ?? "", act: null, approvals: 0 };
  const access = work.fixes[p.connection_id], others = p.other; delete p.other;
  if (f.status !== "open") return { ...p, state: "closed", why: "This finding is not open any more", act: null };
  if (f.plan && !["verified", "undone", "cancelled", "rejected", "not_fixed"].includes(f.plan.status)) return { ...p, state: "planned", why: "There is a fix for this already.", act: null };
  if (p.state === "planned") return f.one_click ? { ...p, state: "by_hand", why: "This needs a decision that only a person can make. The guided fix has the steps." } : { ...p, state: "by_hand", why: "This needs a decision that only a person can make. The guided fix has the steps." };
  if (p.state === "ready") { const a = access.actions.find((k: Row) => k.key === p.act.job.action); if (!access.enabled || a?.allowed === false) return { ...p, state: "off", why: access.enabled ? "This change is switched off for this connection." : "One-click fixes are off for this connection.", act: null }; }
  if (choice && others?.[choice]) { p.act = others[choice]; p.chosen = choice; }
  if (p.act) p.approvals = access.required_approvals[p.act.risk_level] ?? p.approvals;
  return p;
}

const startRun = (p: Row, kind: string) => { p.runs.unshift({ id: id("rrn"), kind, status: "queued", steps: p.acts.map((a: Row) => ({ title: a.title, status: "waiting", calls: [] })), error: null, requested_by: me().email, requested_at: iso(), started_at: null, finished_at: null }); p.run = { kind, status: "queued", error: null, requested_at: iso(), finished_at: null }; };
async function addPlans(b: Row) {
  need("write"); const quick = b.way === "one_click", docs = (await file("findings")).findings, groups = new Map<string, Row[]>(); let skipped = 0, why = "";
  for (const i of b.finding_ids) {
    const f = find("posture/findings", i), q = quick ? preview(i, b.choices?.[i]) : null;
    if (!f || f.status !== "open" || (f.plan && !["verified", "undone", "cancelled", "rejected", "not_fixed"].includes(f.plan.status)) || (quick && q!.state !== "ready")) { skipped++; if (q && q.state !== "planned") why ||= q.why; continue; }
    groups.set(f.subject_id, [...(groups.get(f.subject_id) ?? []), { ...findingFull(docs[i]), act: q?.act }]);
  }
  if (!groups.size) throw no(why ? "NOT_ONE_CLICK" : "ALREADY_PLANNED", why || "There is a plan for this already");
  const plans = [...groups].map(([subject, g]) => {
    const f = g[0], acts = quick ? g.map((x) => x.act as Row).filter((a, i, l) => l.findIndex((o) => o.job.action === a.job.action && o.job.id === a.job.id) === i) : [];
    const risk = RISK[Math.max(...(quick ? acts : g).map((x) => RISK.indexOf(x.risk_level)))] ?? "low", asked = work.fixes[f.connection_id].required_approvals[risk] ?? 1, want = quick ? asked : Math.max(1, asked), number = Math.max(...lists.plans.rows.map((p) => p.number)) + 1;
    const title = short(b.title && groups.size === 1 ? b.title : `${f.subject_name}: ${acts.length === 1 ? low(acts[0].title) : g.length === 1 ? low(f.fix) : `fix ${g.length} findings`}`), status = !b.submit ? "draft" : want === 0 ? "approved" : "in_review";
    const p: Row = { id: id("pln"), number, title, platform: f.platform, connection_id: f.connection_id, connection_name: f.connection_name, subject_type: f.subject_type, subject_id: subject, subject_name: f.subject_name, risk_level: risk, status, assigned_to: b.assigned_to || null, due_at: b.due_at ?? null, created_by: me().email, created_at: iso(), submitted_at: b.submit ? iso() : null, applied_by: null, applied_at: null, verified_at: null, score_now: f.score, score_after: g.length === 1 ? f.score_after : Math.min(100, f.score + g.reduce((a, x) => a + ((x.score_after ?? x.score) - x.score), 0)), required_approvals: want, approvals: 0,
      steps: g.flatMap((x) => x.steps).map((s: Row) => ({ ...s })), steps_total: g.flatMap((x) => x.steps).length, steps_done: 0, type: f.type, way: quick ? "one_click" : "guided", run: null, runs: [], reason: b.reason || null, finding_ids: g.map((x) => x.id), findings: g.map((x) => ({ id: x.id, rule_id: x.rule_id, rule_name: x.rule_name, severity: x.severity, status: "open", detail: x.detail, resolved_at: null })), affected: f.affected_subjects, events: [{ event: b.submit ? "submitted" : "created", actor: me().email, at: iso(), details: { checks: g.map((x) => x.rule_name) } }], reviews: [], native_id: f.native_id, acts, can_undo: false, is_example: true };
    work.plans[p.id] = p; if (status === "approved") startRun(p, "fix");
    add("plans", Object.fromEntries(Object.keys(lists.plans.rows[0]).map((k) => [k, p[k] ?? null])), { risk_level: risk }, f.connection_id); planRow(p); audit("plan.created", "plan", p.id, title, { findings: g.length, submitted: Boolean(b.submit) });
    return { id: p.id, number, title, status };
  });
  return { plans, skipped };
}
function onPlan(i: string, b: Row) {
  const p = work.plans[i], a = b.action, quick = p?.way === "one_click"; if (!p) throw missing("This plan");
  if (["approve", "reject"].includes(a)) need("approve"); else if (!(a === "undo" && may("approve"))) need("write");
  const from = (...s: string[]) => { if (!s.includes(p.status)) throw no("WRONG_STATE", `The plan is ${p.status.replace("_", " ")} now, so this is not possible. Load it again.`); }, busy = ["queued", "running"].includes(p.run?.status), byHand = () => { if (quick) throw no("ONE_CLICK", "This fix carries itself out. Choose to do it by hand first."); };
  let event = a, details: Row = b.comment ? { comment: b.comment } : {};
  if (a === "submit") { from("draft", "rejected", "not_fixed"); Object.assign(p, { status: "in_review", submitted_at: iso(), applied_at: null, applied_by: null, verified_at: null, reviews: [], approvals: 0 }); p.steps.forEach((s: Row) => { delete s.done_at; delete s.done_by; }); event = "submitted"; if (quick && !p.required_approvals) { p.status = "approved"; startRun(p, "fix"); } }
  else if (a === "approve" || a === "reject") {
    from("in_review"); if (p.created_by === me().email) throw no("OWN_PLAN", "Somebody else has to review a plan you wrote"); if (a === "reject" && !b.comment?.trim()) throw bad("Say what has to change"); if (p.reviews.some((r: Row) => r.approver === me().email)) throw no("ALREADY_REVIEWED", "You reviewed this plan already");
    event = a === "approve" ? "approved" : "rejected"; p.reviews.push({ approver: me().email, decision: event, comment: b.comment || null, decided_at: iso() }); p.approvals = p.reviews.filter((r: Row) => r.decision === "approved").length;
    if (a === "reject") p.status = "rejected"; else if (p.approvals >= p.required_approvals) { p.status = "approved"; if (quick) startRun(p, "fix"); }
  } else if (a === "run") { from("approved"); startRun(p, "fix"); event = "run_again"; }
  else if (a === "undo") { from("approved", "applied", "verified", "not_fixed"); if (!quick || !p.can_undo) throw no("NO_UNDO", "There is nothing here that can be taken back"); startRun(p, "undo"); event = "undo_asked"; }
  else if (a === "by_hand") { from("draft", "in_review", "approved", "rejected", "not_fixed"); if (busy) throw no("BUSY", "It is being carried out right now"); if (!p.required_approvals && p.status === "approved") p.status = "in_review"; p.way = "guided"; p.required_approvals = Math.max(1, p.required_approvals); }
  else if (a === "step") { from("approved"); byHand(); const s = p.steps[b.step]; if (!s) throw bad("There is no such step"); if (b.done) { s.done_at = iso(); s.done_by = me().email; } else { delete s.done_at; delete s.done_by; } event = b.done ? "step_done" : "step_reopened"; details = { step: s.title }; }
  else if (a === "applied") { from("approved"); byHand(); for (const s of p.steps) if (!s.done_at) { s.done_at = iso(); s.done_by = me().email; } Object.assign(p, { status: "applied", applied_at: iso(), applied_by: me().email }); }
  else if (a === "cancel") { from("draft", "in_review", "approved", "rejected", "not_fixed"); if (busy) throw no("BUSY", "It is being carried out right now"); p.status = "cancelled"; event = "cancelled"; }
  else if (a === "assign") { p.assigned_to = b.assigned_to || null; p.due_at = b.due_at ?? null; event = "assigned"; details = { assigned_to: p.assigned_to, due_at: p.due_at }; }
  else if (a === "comment") { if (!b.comment?.trim()) throw bad("The comment is empty"); } else throw bad("There is no such action");
  p.steps_done = p.steps.filter((s: Row) => s.done_at).length; p.events.unshift({ event, actor: me().email, at: iso(), details }); planRow(p); audit(`plan.${event}`, "plan", p.id, p.title, details);
  return planFull(p);
}

async function person(i: string, c: Row): Promise<Row> {
  const p = find("identities", i); if (!p) throw missing("This identity");
  const q = { get: (k: string) => (({ principal_id: i, from: c.window_from, to: c.window_to }) as Record<string, string>)[k] ?? "", list: (k: string) => (k === "principal_id" ? [i] : []), all: [] };
  return { id: i, name: p.display_name, platform: p.platform, type: p.principal_type, events: (await choose(q)).hits.length, anomalies: lists.anomalies.rows.filter((a) => a.principal_id === i).length, score: p.score, band: p.score === null ? null : band(p.score), is_privileged: p.is_privileged, owner_team: p.owner_team, last_active_at: p.last_active_at, added_by: me().email, added_at: iso() };
}
/** What is known about the people in an investigation: what was unusual, where the calls came from and what they can reach. */
async function gather(c: Row) {
  const ids: string[] = c.subjects.map((s: Row) => s.id), a = Date.parse(c.window_from), z = Date.parse(c.window_to), inside = (t: string) => { const at = Date.parse(t); return at >= a && at <= z; }, name = (i: string) => c.subjects.find((s: Row) => s.id === i)?.name ?? "";
  c.timeline = [
    ...lists.anomalies.rows.filter((x) => ids.includes(x.principal_id) && inside(x.last_at)).map((x) => ({ kind: "anomaly", id: x.id, at: x.last_at, principal_id: x.principal_id, name: name(x.principal_id), title: x.title, detail: x.observed, severity: x.severity })),
    ...lists.alerts.rows.filter((x) => ids.includes(x.subject_id) && inside(x.created_at)).map((x) => ({ kind: "alert", id: x.id, at: x.created_at, principal_id: x.subject_id, name: x.subject_name, title: x.title, detail: x.detail, severity: x.severity })),
    ...lists.changes.rows.filter((x) => ids.includes(x.principal_id) && inside(x.detected_at)).map((x) => ({ kind: "change", id: String(x.id), at: x.detected_at, principal_id: x.principal_id, name: x.principal_name ?? x.display_name, title: `${x.display_name} ${({ created: "added", deleted: "removed" } as Record<string, string>)[x.change_type] ?? "changed"}`, detail: x.fields.map((f: Row) => f.field).join(", "), severity: null })),
  ].sort((p, q) => (p.at < q.at ? 1 : -1));
  const from = new Map<string, Row>(), before = new Set<string>();
  for (const i of ids) { const q = { get: (k: string) => (({ window: "90d" }) as Record<string, string>)[k] ?? "", list: (k: string) => (k === "principal_id" ? [i] : []), all: [] }, { c: l, hits } = await choose(q); for (const h of hits) { const at = l.end - l.when[h] * 1000, ip = l.ips[l.from[h]]; if (!ip) continue; if (at < a) { before.add(ip); continue; } if (at > z) continue; const no = Number(l.kinds[l.what[h]].result === "denied"), t = new Date(at).toISOString(), x = from.get(ip); if (x) { x.events++; x.denied += no; x.first_at = t; } else from.set(ip, { ip, country: l.kinds[l.what[h]].country, events: 1, denied: no, first_at: t, last_at: t }); } }
  c.addresses = [...from.values()].map((x): Row => ({ ...x, is_new: !before.has(x.ip) })).sort((p, q) => Number(q.is_new) - Number(p.is_new) || q.events - p.events).slice(0, 50);
  const g = await file("graph"), seen = new Set(ids), reach: Row[] = []; let front = new Set(ids);
  for (let d = 0; d < 3 && front.size; d++) { const next = new Set<string>(); for (const e of g.edges as Row[]) if (front.has(e.from) && !seen.has(e.to)) { seen.add(e.to); next.add(e.to); const n = g.nodes[e.to]; if (n && n.kind === "resource") reach.push({ id: n.id, kind: n.kind, name: n.name, platform: n.platform, relation: e.relation, sensitivity: find("resources", n.id)?.sensitivity ?? null, type: n.native_type, writes: e.attributes?.write ?? null }); } front = next; }
  c.reach = reach;
}
const caseRow = (c: Row) => { const r = find("investigations", c.id)!; Object.assign(r, { title: c.title, severity: c.severity, status: c.status, verdict: c.verdict, lead: c.lead, window_from: c.window_from, window_to: c.window_to, updated_at: c.updated_at, closed_at: c.closed_at, notes: c.notes.length, subjects: c.subjects.map((s: Row) => ({ id: s.id, name: s.name, platform: s.platform, type: s.type })) }); mark("investigations", c.id, "status", c.status); };
async function openCase(b: Row) {
  need("write"); if (!b.title?.trim() || !b.principal_ids?.length) throw bad("A title and between 1 and 50 identities are needed");
  const c: Row = { id: id("inv"), number: Math.max(0, ...lists.investigations.rows.map((r) => r.number)) + 1, title: b.title.trim(), summary: b.summary ?? "", severity: b.severity ?? "high", status: "open", verdict: null, lead: b.lead || me().email, window_from: b.window_from ?? iso(now() - 7 * 864e5), window_to: b.window_to ?? iso(), created_by: me().email, created_at: iso(), updated_at: iso(), closed_at: null, notes: [], subjects: [] };
  c.subjects = await Promise.all(b.principal_ids.map((i: string) => person(i, c))); await gather(c);
  work.investigations[c.id] = c; add("investigations", { id: c.id, number: c.number, created_by: c.created_by, created_at: c.created_at }); caseRow(c); audit("investigation.opened", "investigation", c.id, c.title); return { id: c.id };
}
async function onCase(method: string, i: string, what: string | undefined, b: Row) {
  need("write"); const c = work.investigations[i]; if (!c) throw missing("This investigation");
  const note = (kind: string, body: string, event_id: string | null = null) => c.notes.unshift({ id: now(), author: me().email, at: iso(), body, kind, event_id });
  if (method === "PATCH") {
    if (b.status === "closed" && !b.verdict && !c.verdict) throw bad("Choose what it turned out to be before you close it");
    if (b.status && b.status !== c.status) note("status", `Status: ${c.status} → ${b.status}${b.verdict ? `, ${b.verdict}` : ""}`);
    const moved = b.window_from || b.window_to; for (const k of ["title", "summary", "severity", "status", "verdict", "window_from", "window_to"]) if (b[k] !== undefined && b[k] !== null) c[k] = b[k];
    if ("lead" in b) c.lead = b.lead || null; c.closed_at = c.status === "closed" ? c.closed_at ?? iso() : null; if (moved) await gather(c); audit("investigation.changed", "investigation", i, c.title, b);
  } else if (what === "notes") { if (!b.body?.trim()) throw bad("The note is empty or too long"); note(b.kind ?? "note", b.body.trim(), b.event_id ?? null); audit("investigation.noted", "investigation", i, c.title); }
  else { const fresh = b.principal_ids.filter((p: string) => !c.subjects.some((s: Row) => s.id === p)); if (!fresh.length) throw bad("These identities are part of it already, or do not exist any more"); c.subjects.push(...(await Promise.all(fresh.map((p: string) => person(p, c))))); await gather(c); audit("investigation.identities_added", "investigation", i, c.title, { count: fresh.length }); }
  c.updated_at = iso(); caseRow(c); return { id: i };
}

function onConnection(method: string, i: string, what: string | undefined, path: string, b: Row) {
  const c = work.connections[i], row = find("connections", i), f = work.fixes[i]; if (!c || !row) throw missing("This connection");
  if (what === "sync") { need("operate"); throw EXAMPLE; }
  need("integrations");
  if (path.endsWith("/fixes/check") || what === "check") throw no("EXAMPLE_DATA", "This is example data. There is no real platform behind it, so there is nothing to test.");
  if (what === "fixes") {
    if ("ref" in b) throw no("EXAMPLE_DATA", "This is example data. There is no real platform behind it, so it needs no access.");
    if (b.enabled !== undefined) { f.enabled = b.enabled; row.one_click = c.one_click = b.enabled; }
    if (b.allowed_actions) for (const a of f.actions) a.allowed = b.allowed_actions.includes(a.key);
    audit("connection.one_click_changed", "connection", i, row.display_name, b); return f;
  }
  if (method === "DELETE") throw no("EXAMPLE_DATA", "The example keeps its connections. In the real dashboard this removes the connection and everything read from it.");
  if (b.paused !== undefined) { row.status = b.paused ? "suspended" : "active"; mark("connections", i, "status", row.status); }
  if (b.required_approvals) f.required_approvals = c.required_approvals = { ...c.required_approvals, ...b.required_approvals };
  for (const k of ["display_name", "sync_interval_minutes", "environment", "settings", "region"]) if (k in b) row[k] = c[k] = b[k];
  audit(b.paused === undefined ? "connection.changed" : b.paused ? "connection.paused" : "connection.resumed", "connection", i, row.display_name, b); return { ...c, ...row };
}
