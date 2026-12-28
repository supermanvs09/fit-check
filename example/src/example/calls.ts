/* eslint-disable @typescript-eslint/no-explicit-any -- see store.ts */
/** Every call of the example company: a table of who called what, and for each call when, which row and from where. */
import { core, file, parts, type Ask, type Row } from "./store";

type Calls = { kinds: Row[]; ips: (string | null)[]; when: Int32Array; what: Uint16Array; from: Uint16Array; end: number };
let ready: Promise<Calls> | null = null;
export const calls = () => (ready ??= file("activity").then((f) => {
  const n = (s: string): string[] => s.split(","), step = n(f.when), when = new Int32Array(step.length); let t = 0;
  for (let i = 0; i < step.length; i++) when[i] = t += Number(step[i]);
  return { kinds: f.kinds, ips: f.ips, when, what: Uint16Array.from(n(f.what), Number), from: Uint16Array.from(n(f.from), Number), end: Date.parse(f.made) };
}));
const HOURS: Record<string, number> = { "1h": 1, "6h": 6, "24h": 24, "3d": 72, "7d": 168, "30d": 720, "60d": 1440, "90d": 2160 };
const ipv4 = (s: string) => s.split(".").reduce((a: number, x: string) => a * 256 + Number(x), 0);
/** The numbers of the calls that fit, the newest first. */
export async function choose(q: Ask, whole = false): Promise<{ c: Calls; hits: number[]; days: number }> {
  const c = await calls(), hours = HOURS[q.get("window") || "7d"] ?? 168, to = q.get("to") ? Date.parse(q.get("to")) : Infinity, from = q.get("from") ? Date.parse(q.get("from")) : whole && hours > 72 && !["search", "principal_id", "ip", "action", "service", "result", "country", "is_write"].some(q.get) ? (Math.floor(c.end / 864e5) - hours / 24 + 1) * 864e5 : c.end - hours * 36e5;
  const p = parts(), conns = new Set(p.flatMap((k) => core.names.filter((x: Row) => (k.startsWith("p:") ? x.platform === k.slice(2) : `c:${x.id}` === k)).map((x: Row) => x.id)));
  const one = (k: string, f: (r: Row) => any) => { const v = q.list(k); return (x: Row) => !v.length || v.includes(String(f(x))); }, word = q.get("search").toLowerCase();
  const tests = [one("principal_id", (x: Row) => x.principal_id), one("service", (x) => x.service), one("action", (x) => x.action), one("result", (x) => x.result), one("country", (x) => x.country), one("is_write", (x) => x.is_write)];
  const kind = c.kinds.map((x: Row) => (!conns.size || conns.has(x.connection_id)) && tests.every((t) => t(x)) && (!word || `${x.actor} ${x.action} ${x.resource ?? ""} ${x.service}`.toLowerCase().includes(word)));
  const [net, bits]: string[] = q.get("ip").split("/"), size = 2 ** (32 - Number(bits ?? 32)), ip = c.ips.map((a: string | null) => !net || (a !== null && (a === net || (/^[\d.]+$/.test(a) && /^[\d.]+$/.test(net) && Math.floor(ipv4(a) / size) === Math.floor(ipv4(net) / size)))));
  const hits: number[] = [];
  for (let i = 0; i < c.when.length; i++) { const at = c.end - c.when[i] * 1000; if (at < from) break; if (at < to && kind[c.what[i]] && ip[c.from[i]]) hits.push(i); }
  return { c, hits, days: q.get("from") ? Math.floor((Math.min(to, c.end) - from) / 864e5) + 1 : hours / 24 };
}
export const event = (c: Calls, i: number): Row => ({ id: `evt-${i}`, at: new Date(c.end - c.when[i] * 1000).toISOString(), ...c.kinds[c.what[i]], ip: c.ips[c.from[i]] });
export async function activity(q: Ask) {
  const { c, hits } = await choose(q), size = Math.min(100, Number(q.get("page_size") || 25)), n = Math.max(1, Number(q.get("page") || 1)), total = Math.min(hits.length, 10_000);
  return { data: hits.slice((n - 1) * size, Math.min(n * size, 10_000)).map((i) => event(c, i)), pagination: { page: n, page_size: size, total_count: total, total_pages: Math.ceil(total / size), more: hits.length > total } };
}
export async function summary(q: Ask) {
  const { c, hits, days } = await choose(q, true), step = days <= 3 ? "hour" : "day", ms = step === "hour" ? 36e5 : 864e5, sum = { total: hits.length, denied: 0, errors: 0, writes: 0 }, ips = new Set<number>(), when = new Map<number, Row>();
  const tops: Record<string, Map<string, Row>> = { services: new Map(), actions: new Map(), identities_top: new Map(), countries: new Map(), platforms: new Map() };
  const tally = (g: string, k: string | null, make: () => Row, denied: boolean) => { if (!k) return; let x = tops[g].get(k); if (!x) tops[g].set(k, (x = { ...make(), count: 0, denied: 0 })); x.count++; x.denied += Number(denied); };
  for (const i of hits) {
    const x = c.kinds[c.what[i]], no = x.result === "denied", err = x.result === "error", at = Math.floor((c.end - c.when[i] * 1000) / ms) * ms;
    sum.denied += Number(no); sum.errors += Number(err); sum.writes += Number(x.is_write); ips.add(c.from[i]);
    let s = when.get(at); if (!s) when.set(at, (s = { at: new Date(at).toISOString(), total: 0, denied: 0, errors: 0, writes: 0 })); s.total++; s.denied += Number(no); s.errors += Number(err); s.writes += Number(x.is_write);
    tally("services", x.service, () => ({ name: x.service, platform: x.platform }), no); tally("actions", x.action, () => ({ name: x.action, service: x.service, is_write: x.is_write }), no);
    tally("identities_top", x.principal_id, () => ({ id: x.principal_id, name: x.actor, platform: x.platform, type: x.type, connection_name: x.connection_name }), no); tally("countries", x.country, () => ({ name: x.country }), no); tally("platforms", x.platform, () => ({ name: x.platform }), no);
  }
  return { ...sum, identities: tops.identities_top.size, addresses: ips.size, step, series: [...when.values()].sort((a, b) => (a.at < b.at ? -1 : 1)), ...Object.fromEntries(Object.entries(tops).map(([k, m]) => [k, [...m.values()].sort((a, b) => b.count - a.count).slice(0, k === "platforms" ? 12 : 8)])) };
}
