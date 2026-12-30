/* eslint-disable @typescript-eslint/no-explicit-any -- see store.ts */
/** Incidents and exposed secrets of the example: what their pages read, and what people do about them. */
import { audit, id, iso, may, me } from "./index";
import { count, file, find, inScope, lists, mark, missing, page, pick, Refuse, type Ask, type Row } from "./store";

const bad = (m: string) => new Refuse(400, "BAD_REQUEST", m), no = (code: string, m: string) => new Refuse(409, code, m);
const need = (c: string) => { if (!may(c)) throw new Refuse(403, "FORBIDDEN", "Your role does not allow this. Ask an administrator."); };
const within = (list: string) => { const l = lists[list], here = inScope(l); return l.rows.filter((r, i) => r && here(i)); };
const shown = (l: string, i: string, k: string, v: string) => Boolean(lists[l].sets[k]?.[v]?.has(lists[l].at.get(i) ?? -1));
/** A person may only be somebody who is here. */
const known = (e: string) => { if (e && !lists.users.rows.some((u) => u?.email === e && u.is_active)) throw bad("This person is not in the workspace"); };

// ── incidents ───────────────────────────────────────────────────────────
const isOpen = (i: string) => shown("incidents", i, "view", "open");
export function incidentCounts(c: Row): Row {
  const n = (w: Record<string, string>) => count("incidents", w), rows = within("incidents").filter((r) => isOpen(r.id)), month = Date.parse(iso()) - 30 * 864e5;
  const over = within("incidents").filter((r) => shown("incidents", r.id, "view", "resolved") && !r.false_positive && r.resolved_at), took = over.map((r) => (Date.parse(r.resolved_at) - Date.parse(r.first_at)) / 1000).sort((a, b) => a - b), mid = (took.length - 1) / 2;
  return { ...c, median_seconds: took.length ? Math.round((took[Math.floor(mid)] + took[Math.ceil(mid)]) / 2) : null, open: rows.length, urgent: n({ view: "open", priority: "P1" }), nobody: rows.filter((r) => !r.assigned).length, mine: rows.filter((r) => r.assigned?.to === me().email).length, resolved: n({ view: "resolved" }), resolved_month: over.filter((r) => Date.parse(r.resolved_at) > month).length, minor: n({ view: "minor" }), steps_open: rows.reduce((a, r) => a + r.actions.all - r.actions.done, 0) };
}
export function ruleCounts(): Row {
  const n = (w: Record<string, string>) => count("incident_rules", w);
  return { open: n({ status: "open" }), critical: n({ status: "open", severity: "critical" }), alone: n({ status: "open", incident: "without" }), resolved: n({ status: "resolved" }), accepted: n({ status: "accepted" }), paused: n({ status: "paused" }) };
}
const doc = async (kind: "incidents" | "rules", i: string, what: string): Promise<Row> => { const x = (await file("incidents"))[kind][i]; if (!x) throw missing(what); return x; };
/** What a mitigation holds back, and how far every way is closed by it: the same counting as in the backend. */
function closed(x: Row) {
  const needless = new Set<string>(), say = (m: Row) => (m.target && !m.name.toLowerCase().includes(m.target.toLowerCase()) ? `${m.name}: ${m.target}` : m.name), done = new Set(x.actions.filter((m: Row) => isDone(m) && !m.by_hand?.not_required).map(say)), of = (l: Row[]) => (!l.length ? 0 : l.every((h) => h.state === "done") ? 3 : l.every((h) => h.state !== "none") ? 2 : l.some((h) => h.state !== "none") ? 1 : 0);
  for (const m of x.actions) if (m.by_hand?.not_required) needless.add(say(m));
  for (const m of [...x.story, ...x.next, ...x.next.flatMap((n: Row) => n.then)]) for (const h of m.holds) if (h.by) h.state = done.has(h.by) ? "done" : needless.has(h.by) ? "none" : "todo";
  for (const n of x.next) n.state = ["open", "partly", "planned", "cut"][Math.max(of(n.holds), of(x.story[n.from].holds))];
}
const STEPS = ["confirm", "timeline", "source", "changes", "contain", "passwords", "findings"];
const isDone = (m: Row) => m.status === "EXECUTED" || Boolean(m.by_hand);
const brief = (i: string, x: Row) => { const r = find("incidents", i); return r ? { ...x, state: r.state } : x; };

export async function readIncidents(b: string | undefined, c: string | undefined, q: Ask, counts: Row): Promise<any> {
  if (!b) {
    const rows = pick("incidents", q, { assigned: (r, v) => (v === "nobody" ? !r.assigned : v === "me" ? r.assigned?.to === me().email : Boolean(r.assigned)) }, { view: "open" });
    return { ...page(q.get("view") === "resolved" ? [...rows].sort((a, b) => (b.resolved_at ?? "").localeCompare(a.resolved_at ?? "")) : rows, q), available: true, counts };
  }
  if (b === "accounts") {
    if (q.get("view") === "all") return page(pick("incident_accounts_all", q, { view: () => true }), q);
    return page(pick("incident_accounts", q, { view: () => true }).map((r) => { const ids = r.ids.filter(isOpen); return { ...r, ids, incidents: ids.length, open: ids.length }; }).filter((r) => r.open).map(({ open: _, ...r }) => r), q);
  }
  if (b === "critical") return page(pick("incident_critical", q, {}, { days: "30" }).map((r) => { const i = r.incident_id && find("incidents", r.incident_id); return i ? { ...r, incident_state: i.state } : r; }), q);
  if (b === "rules" && !c) return { ...page(pick("incident_rules", q, q.get("status") === "all" ? { status: () => true } : {}, { status: "open" }), q), counts: ruleCounts(), own_list: true };
  if (b === "rules") { const x = await doc("rules", c!, "This entry"); return { ...x, ...find("incident_rules", c!), incidents: x.incidents.map((i: Row) => brief(i.id, i)) }; }
  const x = await doc("incidents", b, "This incident"), { alerts: _, accounts: __, platforms: ___, actions: ____, ...row } = find("incidents", b) ?? {};
  if (x.state === "merged") return x;
  return { ...x, ...row, left: x.actions.filter((m: Row) => !isDone(m)).length, related: x.related.map((r: Row) => brief(r.id, r)), triggered: x.triggered.map((t: Row) => ({ ...t, status: find("incident_rules", t.id)?.status ?? t.status })) };
}

export async function actIncidents(y: string, z: string, step: string | undefined, body: any): Promise<any> {
  need("write"); const note = body.note?.trim() ?? "";
  if (y === "rules") {
    for (const i of body.ids) {
      const r = find("incident_rules", i); if (!r) continue; const x = await doc("rules", i, "This entry"), a = body.action;
      if (a === "close") Object.assign(r, { status: "resolved", resolved_at: iso() });
      else if (a === "reopen") { Object.assign(r, { status: "open", resolved_at: null, until: null }); x.accepted_reason = null; }
      else if (a === "accept") { if (!note) throw bad("Write down why this is accepted"); r.status = "accepted"; x.accepted_reason = note; }
      else if (a === "pause") Object.assign(r, { status: "paused", until: body.until });
      else if (a === "assign") { known(body.assigned_to); r.assigned_to = body.assigned_to || null; }
      else { if (!note) throw bad("The note is empty"); const at = new Date(iso()); x.notes = [x.notes, `${at.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })} ${at.toISOString().slice(11, 16)}, ${me().email}: ${note}`].filter(Boolean).join("\n"); }
      mark("incident_rules", i, "status", r.status); audit(`triggered.${a}`, "triggered_rule", i, `${r.rule_name} ${r.subject ?? ""}`, { note });
    }
    return { changed: body.ids.length };
  }
  if (z === "guide") {
    const x = await doc("incidents", y, "This incident"), title = find("incidents", y)?.title; if (!STEPS.includes(step!)) throw new Refuse(404, "STEP_NOT_FOUND", "This step does not exist");
    x.guide = x.guide.filter((g: Row) => g.step !== step); if (body.done) x.guide.push({ step, by: me().email, at: iso() });
    audit(body.done ? "incident.step_done" : "incident.step_undone", "incident", y, title, { step }); return { done: Boolean(body.done) };
  }
  if (z === "steps") {
    const x = await doc("incidents", y, "This incident"), m = x.actions.find((s: Row) => s.id === step), r = find("incidents", y)!; if (!m) throw missing("This step");
    if (body.done && !note) throw bad("Write down what was done, or why it is not required, in at most 2000 characters");
    if (body.done && body.not_required && !may("waive")) throw new Refuse(403, "FORBIDDEN", "Only an administrator can say that a step is not required");
    if (m.status === "EXECUTED" || r.state !== "open") throw no("MITIGATION_DONE", "This step is done already");
    if (body.done) m.by_hand = { note, by: me().email, at: iso(), not_required: Boolean(body.not_required) }; else delete m.by_hand;
    closed(x);
    r.actions = { all: x.actions.length, done: x.actions.filter(isDone).length }; audit(body.done ? body.not_required ? "incident.not_required" : "incident.done_by_hand" : "incident.not_done", "incident", y, `${m.name} ${m.target ?? ""}`, { note }); return { done: Boolean(body.done) };
  }
  for (const i of body.ids) {
    const r = find("incidents", i); if (!r) throw missing("This incident"); const x = await doc("incidents", i, "This incident");
    if (body.action === "assign") { known(body.assigned_to); if (body.assigned_to) r.assigned = { to: body.assigned_to, by: me().email, at: iso() }; else delete r.assigned; if (!r.assigned) delete x.assigned; }
    else if (body.action === "note") { if (!note) throw bad("The note is empty"); x.notes.unshift({ id: id("ntc"), body: note, author: me().email, at: iso() }); }
    else if (body.action === "false_positive") {
      if (!note) throw bad("Write down why this was no attack");
      if (r.state !== "open") throw no("INCIDENT_CLOSED", "This incident is resolved already");
      const at = iso(), by = me().email; Object.assign(r, { was: r.status, state: "resolved", status: "FALSE_POSITIVE", resolved_at: at, resolved_by: by, false_positive: { reason: note, by, at } }); mark("incidents", i, "view", r.critical === 0 ? "minor" : "resolved");
    } else if (body.action === "reopen") {
      if (!r.false_positive) throw no("NOT_FALSE_POSITIVE", "Only an incident that was called a false positive can be opened again");
      Object.assign(r, { state: "open", status: r.was, resolved_at: null, resolved_by: null }); delete r.false_positive; delete r.was; mark("incidents", i, "view", r.critical === 0 ? "minor" : "open");
    } else {
      if (r.state !== "open") throw no("INCIDENT_CLOSED", "This incident is resolved already");
      const left = x.actions.filter((m: Row) => !isDone(m)).length;
      if (left) throw no("MITIGATIONS_OPEN", left === 1 ? "One mitigation is still open. Carry it out first, or say that it was done by hand or is not required." : `${left} mitigations are still open. Carry them out first, or say that they were done by hand or are not required.`);
      Object.assign(r, { state: "resolved", status: "RESOLVED", resolved_at: iso(), resolved_by: me().email }); mark("incidents", i, "view", r.critical === 0 ? "minor" : "resolved");
    }
    audit(`incident.${body.action}`, "incident", i, r.title, { note, assigned_to: body.assigned_to ?? "" });
  }
  return { changed: body.ids.length };
}

// ── exposed secrets ─────────────────────────────────────────────────────
const LEAKS = ["exposure", "exposure_history"], waits = (l: string, r: Row) => shown(l, r.id, "view", "review") || shown(l, r.id, "view", "confirmed");
export const leak = (i: string): Row | undefined => find("exposure", i) ?? find("exposure_history", i);
export function leakCounts(l = "exposure"): Row {
  const n = (w: Record<string, string>) => count(l, w), rows = within(l), open = rows.filter((r) => waits(l, r));
  return { ...Object.fromEntries(["review", "confirmed", "fixed", "dismissed", "filtered"].map((v) => [v, n({ view: v })])), unsure: open.filter((r) => r.lane === "unsure" && !r.decision).length, live: rows.filter((r) => r.detection_status === "active" && r.verification === "live" && r.decision !== "false_alarm" && r.lane !== "hidden").length, secrets: new Set(open.map((r) => `${r.secret_type} ${r.redacted}`)).size, repositories: new Set(open.map((r) => r.repository_path)).size };
}
export async function readLeaks(b: string | undefined, q: Ask): Promise<any> {
  need("exposure"); const l = q.get("history") === "true" ? LEAKS[1] : LEAKS[0];
  if (!b) return { ...page(pick(l, q, { history: () => true, repository: (r, v) => v.split(",").includes(r.repository_path) }, { view: "review" }), q), counts: leakCounts(l), scanner: true };
  const x = (await file("leaks")).leaks[b]; if (!x) throw missing("This entry"); return { ...x, ...leak(b) };
}
/** How many secrets of a repository still wait follows from what was decided. */
export function readRepositories(q: Ask, counts: Row): any {
  need("exposure"); const open = lists.exposure.rows.filter((r) => waits("exposure", r)), of = (r: Row) => open.filter((x) => x.repository_path === r.path && x.code_host === r.code_host);
  return { ...page(pick("repositories", q).map((r) => ({ ...r, open: of(r).length, live: of(r).filter((x) => x.verification === "live").length })), q), counts };
}
export function actLeaks(body: any): any {
  need("exposure"); const a: string = body.action, note = body.note?.trim() ?? "";
  if (["false_alarm", "accepted"].includes(a) && !note) throw bad("Write down why, so that nobody has to look at it again");
  if (body.hide && a !== "false_alarm") throw bad("Only a false alarm can be hidden");
  const undo = a === "undecided", same = (x: Row, y: Row) => x.file_path === y.file_path && x.secret_type === y.secret_type && x.redacted === y.redacted;
  const settle = (l: string, r: Row) => { mark(l, r.id, "lane", r.lane); mark(l, r.id, "view", r.detection_status !== "active" ? "fixed" : r.decision === "real" ? "confirmed" : r.decision || r.lane === "hidden" ? "dismissed" : ["likely", "unsure"].includes(r.lane) ? "review" : "filtered"); };
  for (const l of LEAKS) for (const i of body.ids) {
    const r = find(l, i); if (!r) continue;
    Object.assign(r, { decision: undo ? null : a === "fixed" ? "real" : a, decision_note: undo ? null : note || null, decided_by: undo ? null : me().email, decided_at: undo ? null : iso() }, a === "fixed" ? { detection_status: "remediated", remediated_at: iso() } : undo && r.detection_status === "remediated" ? { detection_status: "active", remediated_at: null } : {});
    if (body.hide) for (const x of lists[l].rows.filter((x) => same(x, r))) { x.was ??= x.lane; x.lane = "hidden"; settle(l, x); }
    if (undo) for (const x of lists[l].rows.filter((x) => x.was && same(x, r))) { x.lane = x.was; delete x.was; settle(l, x); }
    settle(l, r); audit(`leak.${a}`, "secret_finding", i, `${r.repository_path} ${r.file_path}`, { note, hidden: Boolean(body.hide) });
  }
  return { changed: body.ids.length };
}
