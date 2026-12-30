/* eslint-disable @typescript-eslint/no-explicit-any -- see store.ts */
/** Threat investigation in the example: the recorded cases, and the filters of the server over their events. */
import { audit, iso, may, now } from "./index";
import { missing, Refuse, type Ask, type Row } from "./store";

const bad = (m: string) => new Refuse(400, "BAD_REQUEST", m), noLogs = () => new Refuse(409, "EXAMPLE_DATA", "This is example data. Your own logs are read in the real dashboard.");
const LEVEL = ["info", "low", "medium", "high", "critical"], RANGE: Record<string, number> = { "1h": 1, "6h": 6, "24h": 24, "7d": 168, "30d": 720 };
const SORT: Record<string, (e: Row) => string | null> = { time: (e) => e.event_time, actor: (e) => e.actor, event: (e) => e.event_name, service: (e) => e.event_source, region: (e) => e.aws_region, error: (e) => e.error_code, ip: (e) => e.source_ip };
/** What each filter of the events looks at. */
const FIELD: Record<string, (e: Row) => string | null | undefined> = {
  actor: SORT.actor, ip: SORT.ip, key: (e) => e.access_key, source: SORT.service, region: SORT.region, error: SORT.error, event_name: SORT.event, account: (e) => e.account, session: (e) => e.session_name,
  type: (e) => e.more.event?.userIdentity?.type, hour: (e) => e.event_time.slice(0, 13), day: (e) => e.event_time.slice(0, 10),
};

/** Unlike the rest of the example, a case keeps its dates: it is about logs of a certain time, and its texts name the days. */
const kept = new Map<string, Promise<any>>();
const load = (name: string) => { let f = kept.get(name); if (!f) { f = fetch(`/example/${name}.json`).then((r) => { if (!r.ok) throw new Error(`example/${name}.json is missing`); return r.json(); }); f.catch(() => kept.delete(name)); kept.set(name, f); } return f; };
const events = async (id: string): Promise<Row[]> => (await load("case-events")).events[id] ?? [];
const cut = <T,>(rows: T[], q: Ask, def: number, most: number) => { const n = Number(q.get("limit")) || def, from = Math.max(0, Number(q.get("offset")) || 0); return n ? rows.slice(from, from + Math.min(n, most)) : rows; };
const has = (text: unknown, word: string) => String(text ?? "").toLowerCase().includes(word);

function wanted(c: Row, all: Row[], q: Ask, skip = ""): Row[] {
  const tests: ((e: Row) => boolean)[] = [], get = (k: string) => q.get(k).trim();
  for (const [k, of] of Object.entries(FIELD)) {
    if (k === skip) continue;
    const same = (e: Row, v: string) => of(e) === v || (k === "source" && of(e) === `${v}.amazonaws.com`), yes = get(k), no = get(`not_${k}`);
    if (yes) tests.push((e) => same(e, yes));
    if (no) tests.push((e) => !same(e, no));
  }
  const time = (e: Row) => Date.parse(e.event_time), range = get("range"), from = get("from"), to = get("to"), word = get("q"), finding = get("finding"), source = get("file");
  if (range) { const last = all.reduce((m, e) => Math.max(m, time(e)), 0) - (RANGE[range] ?? 0) * 36e5; tests.push((e) => time(e) >= last); }
  if (from) { const at = Date.parse(from); tests.push((e) => time(e) >= at); }
  if (to) { const day = !to.includes("T"), at = Date.parse(to) + (day ? 864e5 : 0); tests.push((e) => (day ? time(e) < at : time(e) <= at)); }
  if (get("errors") === "1") tests.push((e) => e.error_code !== null);
  if (get("writes") === "1") tests.push((e) => e.write);
  if (source) tests.push((e) => String(e.more.file_id) === source);
  if (finding) { const ids = new Set<string>(c.findings[finding]?.evidence ?? []); tests.push((e) => ids.has(e.event_id)); }
  if (word) { const w = word.toLowerCase(); tests.push((e) => [e.event_name, e.actor, e.source_ip, e.access_key, e.more.event?.userAgent, e.session_name].some((x) => has(x, w)) || e.event_id === word); }
  return all.filter((e) => tests.every((t) => t(e)));
}

const byWeight = (a: Row, b: Row) => LEVEL.indexOf(b.severity) - LEVEL.indexOf(a.severity) || (a.first < b.first ? -1 : a.first > b.first ? 1 : Number(a.id) - Number(b.id));
const OWN = ["details", "description", "remediation", "source", "origin", "ips", "keys", "sessions", "evidence", "evidence_total", "evidence_events"];
/** One finding as its list shows it, one event likewise: without what only its own page needs. */
const without = (r: Row, keys: string[]): Row => Object.fromEntries(Object.entries(r).filter(([k]) => !keys.includes(k)));

export async function readCases(path: string[], q: Ask): Promise<any> {
  const { cases } = await load("cases"), [id, what, one] = path;
  if (path[0] === "upload-config") return { direct: false };
  if (!id) return { cases: Object.values<Row>(cases).map((c) => c.row), tables: true, service: false, review: true };
  const c: Row = cases[id]; if (!c) throw missing("This case");
  const findings = Object.values<Row>(c.findings).sort(byWeight);
  switch (what) {
    case "summary": return { ...c.summary, accounts: c.summary.accounts.map((a: Row) => ({ ...a, name: c.settings.accounts.find((x: Row) => x.id === a.v)?.name ?? a.name })) };
    case "analysis": {
      if (!c.analysis) return null;
      const open = findings.filter((f) => !f.cleared);
      return { ...c.analysis, counts: Object.fromEntries(LEVEL.map((s) => [s, open.filter((f) => f.severity === s).length])), cleared: findings.length - open.length, review_pending: Boolean(c.decided) || c.analysis.review_pending };
    }
    case "findings": {
      if (one) { const f = c.findings[one]; if (!f) throw missing("This finding"); return without(f, ["evidence"]); }
      const s = LEVEL.indexOf(q.get("severity")), min = LEVEL.indexOf(q.get("min")), word = q.get("q").trim().toLowerCase(), status = q.get("status");
      const rows = findings.filter((f) => (s >= 0 ? LEVEL.indexOf(f.severity) === s : LEVEL.indexOf(f.severity) >= min) && (status === "all" || (status === "cleared") === Boolean(f.cleared)) && (!word || [f.title, f.summary, f.actor, f.rule_id, f.tactic, f.target].some((x) => has(x, word))));
      return { findings: cut(rows, q, 0, 500).map((f) => without(f, OWN)), total: rows.length };
    }
    case "identities": {
      const kind = q.get("kind"), nature = q.get("nature"), word = q.get("q").trim().toLowerCase(), rows = (c.identities as Row[]).filter((x) => (!kind || x.kind === kind) && (!word || has(x.actor, word))), chosen = rows.filter((x) => !nature || x.nature === nature);
      const natures: Record<string, number> = { human: 0, "non-human": 0 }; for (const x of rows) natures[x.nature] = (natures[x.nature] ?? 0) + 1;
      return { identities: cut(chosen, q, 5000, 5000), total: chosen.length, natures };
    }
    case "files": { const s = q.get("status").trim(), rows = (c.files.rows as Row[]).filter((f) => !s || f.status === s); return { ...c.files, rows: cut(rows, q, 50, 500), total: rows.length }; }
    case "settings": return c.settings;
    case "admins": return { admins: c.admins };
    case "analyze": return { state: "idle" };
    case "export": throw new Refuse(409, "EXAMPLE_DATA", "This is example data. The assessment service makes these files in the real dashboard.");
    case "event-values": {
      const field = q.get("field"), of = FIELD[field]; if (!of) throw bad("This filter is not supported");
      const n = new Map<string, number>(); for (const e of wanted(c, await events(id), q, field)) { const v = of(e); if (v) n.set(v, (n.get(v) ?? 0) + 1); }
      return { field, values: [...n].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count || (a.value < b.value ? -1 : 1)).slice(0, field === "hour" || field === "day" ? 2000 : 200) };
    }
    case "events": {
      const all = await events(id);
      if (one) { const e = all.find((x) => x.event_id === one); if (!e) throw missing("This event"); return { ...e.more, findings: e.more.findings.map((f: Row) => ({ ...f, cleared: Boolean(c.findings[f.id]?.cleared) })) }; }
      const key = q.get("sort"), of = SORT[key.replace(/^-/, "")] ?? SORT.time, way = !key || key.startsWith("-") ? -1 : 1, rows = wanted(c, all, q), ends = all.map((e) => e.event_time as string).sort();
      // What is empty comes last, whichever way it is sorted.
      const cmp = (a: string | null, b: string | null) => (a === b ? 0 : a === null ? 1 : b === null ? -1 : a < b ? -way : way);
      rows.sort((a, b) => cmp(of(a), of(b)) || cmp(a.event_time, b.event_time) || cmp(a.event_id, b.event_id));
      return { offset: Number(q.get("offset")) || 0, limit: Math.min(Number(q.get("limit")) || 50, 500), capped: false, first: ends[0] ?? null, last: ends[ends.length - 1] ?? null, all: all.length, total: rows.length, rows: cut(rows, q, 50, 500).map((e) => without(e, ["more"])) };
    }
  }
  throw new Refuse(404, "NOT_FOUND", "The example has no answer for this");
}

/** What a person decides about a case. New cases and new logs need the real dashboard. */
export async function actCases(method: string, path: string[], b: Row): Promise<any> {
  if (!may("write")) throw new Refuse(403, "FORBIDDEN", "Your role does not allow this. Ask an administrator.");
  const { cases } = await load("cases"), [id, what, one] = path, c: Row = cases[id]; if (id && !c) throw missing("This case");
  const did = (action: string, details: Row | null = null) => audit(`case.${action}`, "case", id, c.row.name, details), at = iso();
  switch (id ? `${method} ${what ?? ""}` : "") {
    case "PUT findings": {
      const f = c.findings[one], note = String(b.note ?? "").trim(); if (!f) throw missing("This finding"); if (!["open", "confirmed", "benign", "false_positive"].includes(b.status)) throw bad("Choose what it turned out to be");
      f.review = b.status; f.cleared = b.status === "benign" ? { note, by: "a person, as expected", at } : b.status === "false_positive" ? { note, by: "a person, as a false positive", at } : null;
      c.decided = true; did("reviewed", { finding: Number(one), status: b.status }); return { id: one, status: b.status };
    }
    case "PUT accounts": { const l: Row[] = b.accounts ?? []; c.settings.accounts = [...(c.settings.accounts as Row[]).filter((a) => a.events).map((a) => ({ ...a, name: l.find((x) => x.id === a.id)?.name ?? "" })), ...l.filter((x) => !c.settings.accounts.some((a: Row) => a.id === x.id && a.events)).map((x) => ({ id: x.id, name: x.name, events: 0 }))]; did("accounts_named", { count: l.length }); return { saved: true }; }
    case "PUT admins": c.admins = (b.admins as string[]).map((x) => x.trim()).filter(Boolean); did("admins_saved", { count: c.admins.length }); return { saved: true };
    case "POST allowlist": {
      const e = { rule_id: String(b.rule_id ?? "").trim(), actor: String(b.actor ?? "").trim(), ip: String(b.ip ?? "").trim(), note: String(b.note ?? "").trim() }; if (!e.rule_id && !e.actor && !e.ip) throw bad("Say at least which detection, which identity or which address is expected");
      c.settings.allowlist.push({ id: String(now()), ...e, created: at }); did("expected_added", { rule: e.rule_id, identity: e.actor, ip: e.ip }); return { saved: true };
    }
    case "DELETE allowlist": c.settings.allowlist = c.settings.allowlist.filter((x: Row) => x.id !== one); did("expected_removed"); return { saved: true };
  }
  throw noLogs();
}
