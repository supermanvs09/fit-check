"use client";
import { DesktopTowerIcon, GlobeSimpleIcon, GraphIcon, TargetIcon, UserIcon } from "@phosphor-icons/react";
import { Check, X } from "lucide-react";
import { useMemo, useState } from "react";
import { country, plural, time } from "@/lib/format";
import { useGet, useNames, useParam } from "@/lib/hooks";
import type { Graph, GraphNode, IncidentFull } from "@/lib/types";
import { PlatformTile } from "./brand";
import { moment } from "./incident";
import { Key, Lanes, many, Strip, type Lane, type Spot, type Tie } from "./lanes";
import { RecordDrawer } from "./peek";
import { SAID } from "./record";
import { Button, IconButton, LinkButton, Segmented, Tip } from "./ui";

/** What an object of the graph says about itself. What would hurt is red. */
export function spotOf(x: GraphNode, type: string, more?: Partial<Spot>): Spot {
  const grave = x.sensitivity === "restricted";
  return { id: x.id, name: x.name, kind: type, face: { platform: x.platform, type: x.native_type }, hot: grave, weight: (grave ? 100 : x.sensitivity === "confidential" ? 60 : 0) + (x.score === null ? 0 : 50 - x.score / 2), line: grave ? <>{type}, <span className="text-bad-ink">restricted</span></> : type, ...more };
}
export const ADMIN = <span className="text-bad-ink">Administrator rights</span>;
/** Work that takes something out of the hands of the attacker, by its name. */
const HOLDS = /block|disab|isolat|suspend|deactiv|quarantin|revok|terminat|delet|remov|take away|sessions|chang|reset|rotat/i;
/** What is held already, and by which mitigation. Only what was carried out counts. */
const contained = (d: IncidentFull) => new Map(d.actions.filter((m) => m.target && (m.status === "EXECUTED" || (m.by_hand && !m.by_hand.not_required)) && HOLDS.test(m.name)).map((m) => [m.target!.toLowerCase(), m]));
/** The events, turned into who was used, what was touched with it and where it went on from there. Only what was seen. */
function touched(d: IncidentFull, type: (k: string) => string) {
  const from = new Map<string, Spot>(), who = new Map<string, Spot>(), hit = new Map<string, Spot>(), on = new Map<string, Spot>(), ties = new Map<string, Tie>(), events = new Map<string, string[]>(), been = new Set<string>(), held = contained(d);
  const acts = new Set(d.alerts.map((a) => a.actor?.toLowerCase())), ips = new Set(d.accounts.filter((a) => a.kind === "ip").map((a) => a.name.toLowerCase()));
  const tie = (a: string, b: string, hot: boolean, words: [string, string]) => { const k = `${a}>${b}`, old = ties.get(k); if (a === b) return; if (old) old.hot ||= hot; else ties.set(k, { from: a, to: b, hot, words }); };
  const note = (id: string, rule: string, hot: boolean, s?: Spot) => { events.set(id, [...(events.get(id) ?? []), rule]); if (s && hot) { s.hot = true; } if (s) s.weight = (s.weight ?? 0) + (hot ? 10 : 1); };
  for (const x of d.accounts) if (x.kind !== "ip") who.set(x.name.toLowerCase(), { id: `who/${x.name.toLowerCase()}`, name: x.name, kind: "account", face: x.record?.sure ? { platform: x.record.platform, type: x.record.type } : undefined, sign: UserIcon, line: x.record?.sure ? type(x.record.type) : "Account", weight: 0 });
  for (const a of d.alerts) {
    const e = a.entities ?? {}, hot = a.severity === "critical", name = a.actor?.toLowerCase() ?? "", me = ips.has(name) ? undefined : who.get(name); let start = "";
    // A machine the attack had already reached is not where it came from.
    if (e.from ? !been.has(e.from.toLowerCase()) : Boolean(e.ip)) {
      const k = (e.from ?? e.ip!).toLowerCase(); start = `from/${k}`;
      if (!from.has(k)) from.set(k, { id: start, name: e.from ?? e.ip!, kind: e.from ? "machine" : "address", sign: e.from ? DesktopTowerIcon : GlobeSimpleIcon, line: ["Came from here", e.from ? e.ip : e.country && country(e.country)].filter(Boolean).join(", "), weight: 0 });
      note(start, a.rule_name, false, from.get(k));
    }
    if (me) { note(me.id, a.rule_name, hot, me); me.hot = false; if (start) tie(start, me.id, false, ["Used from here", "It came from here"]); }
    const goals: Spot[] = [], onward = e.from && e.to && e.from !== e.to && been.has(e.from.toLowerCase()) ? `to/${e.from.toLowerCase()}` : "";
    if (e.to) goals.push({ id: `to/${e.to.toLowerCase()}`, name: e.to, kind: "machine", sign: DesktopTowerIcon });
    if (e.target) goals.push({ id: `at/${e.target.toLowerCase()}`, name: e.target, kind: "other thing", sign: TargetIcon });
    if (e.user && e.user.toLowerCase() !== name) { const u = who.get(e.user.toLowerCase()); if (u && acts.has(e.user.toLowerCase())) { if (me) tie(me.id, u.id, hot, ["Taken over with it", "It was taken over by this"]); } else goals.push({ id: `user/${e.user.toLowerCase()}`, name: e.user, kind: "account", sign: UserIcon }); }
    for (const s of goals) {
      const far = on.has(s.id) || (onward && s.kind === "machine" && !hit.has(s.id)), x = (far ? on : hit).get(s.id) ?? s; (far ? on : hit).set(s.id, x); note(s.id, a.rule_name, hot, x);
      if (far && onward && s.kind === "machine") tie(onward, s.id, hot, [`Reached from here${a.actor ? `, as ${a.actor}` : ""}`, "Came from here"]);
      else if (!(far && e.from && e.from === e.to) && (me || start)) tie(me?.id ?? start, s.id, hot, [a.rule_name, a.rule_name]);
    }
    if (e.to) been.add(e.to.toLowerCase());
  }
  // Moves the engine wrote down and no event shows.
  for (const h of d.hops) {
    const to = h.target.toLowerCase(), src = h.source.toLowerCase(), id = `to/${to}`; if (to === src || from.has(to) || hit.has(id) || on.has(id)) continue;
    const s: Spot = { id, name: h.target, kind: "machine", sign: DesktopTowerIcon, weight: 1, line: h.actor ? `Reached as ${h.actor}` : "Reached" }, near = hit.has(`to/${src}`) || on.has(`to/${src}`) ? `to/${src}` : from.has(src) ? `from/${src}` : "";
    (near.startsWith("to/") ? on : hit).set(id, s); if (near) tie(near, id, false, ["Reached from here", "Came from here"]);
  }
  for (const s of who.values()) { const l = events.get(s.id); if (l) s.line = plural(l.length, "event"); }
  // Somebody in the list of accounts to whom something was done, but who did nothing, was touched.
  for (const [k, s] of who) if (hit.has(`user/${k}`) || !events.has(s.id)) who.delete(k);
  for (const s of [...hit.values(), ...on.values()]) { const l = [...new Set(events.get(s.id))]; if (l.length) s.line = l.length === 1 ? l[0] : plural(events.get(s.id)!.length, "event"); }
  const stopped: { spot: Spot; by: string }[] = [];
  for (const s of [...from.values(), ...who.values(), ...hit.values(), ...on.values()]) { const m = held.get(s.name.toLowerCase()); if (m) { stopped.push({ spot: s, by: m.name }); s.line = <><span className="text-good-ink">Contained</span>, {s.line}</>; } }
  // Where an address only leads to an account, the line between the two stays: there is no other from it.
  const list = [...ties.values()]; for (const t of list) if (t.from.startsWith("from/") && t.to.startsWith("who/") && !list.some((x) => x.from === t.from && !x.to.startsWith("who/"))) t.stay = true;
  const lanes: Lane[] = [{ key: "who", title: "Compromised", spots: [...from.values(), ...who.values()] }, { key: "hit", title: "Impact", spots: [...hit.values()] }, { key: "on", title: "Spread from there", spots: [...on.values()] }].filter((l) => l.spots.length);
  return { lanes, ties: list, events, stopped, used: from.size + who.size, hit: hit.size, on: on.size };
}
/** What the accounts of the incident may do beside it, two steps far. */
function within(g: Graph, d: IncidentFull, type: (k: string) => string, platform: (k: string) => string) {
  const sure = new Map(d.accounts.flatMap((a) => (a.record ? [[a.record.id, a.record.sure] as const] : []))), deep = new Map(g.nodes.map((x) => [x.id, x.depth])), admin = new Set(g.edges.filter((e) => e.attributes?.admin === true).map((e) => e.to));
  const lane = (n: number) => g.nodes.filter((x) => x.depth === n).map((x) => spotOf(x, type(x.native_type), n === 0 ? { hot: false, kind: "account", line: sure.get(x.id) ? type(x.native_type) : `Same name in ${platform(x.platform)}` } : admin.has(x.id) ? { hot: true, weight: 200, line: ADMIN } : {}));
  const lanes: Lane[] = [{ key: "who", title: "Accounts used", spots: lane(0) }, { key: "one", title: "They can use", spots: lane(1) }, { key: "two", title: "And from there", spots: lane(2) }].filter((l) => l.spots.length);
  return { lanes, ties: g.edges.filter((e) => deep.has(e.from) && deep.has(e.to)).map((e): Tie => ({ from: e.from, to: e.to, heavy: e.attributes?.writes === true, words: SAID(e) })), more: g.nodes.filter((x) => x.depth > 0).length };
}

export function Blast({ d }: { d: IncidentFull }) {
  const n = useNames(), [view, setView] = useParam("reach", "touched"), [picked, setPicked] = useState(""), [look, setLook] = useState("");
  const known = d.accounts.filter((a) => a.record).slice(0, 60), q = useGet<Graph>(known.length ? "/graph" : null, { focus: known[0]?.record?.id, also: known.slice(1).map((a) => a.record!.id).join(","), way: "out", depth: 2 });
  const t = useMemo(() => touched(d, n.type), [d, n]), r = useMemo(() => (q.data ? within(q.data, d, n.type, n.platform) : null), [q.data, d, n]);
  const reach = view === "all" && r !== null && r.more > 0, { lanes, ties } = reach ? r : t, strange = d.accounts.filter((a) => !a.record && a.kind !== "ip").map((a) => a.name);
  const sure = t.used + t.hit + t.on, all = useMemo(() => new Map(lanes.flatMap((l) => l.spots.map((s) => [s.id, s]))), [lanes]), p = all.get(picked), rules = [...new Set(t.events.get(picked))];
  const record = reach ? picked : d.accounts.find((a) => p?.id === `who/${a.name.toLowerCase()}` && a.record)?.record?.id;
  return (
    <section aria-label="Blast radius" className="panel overflow-clip rounded-lg border bg-surface">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b px-5 py-3.5">
        <div className="min-w-0 flex-1 basis-64"><h2 className="text-md">{reach ? "What the attacker could still reach" : "Blast radius"}</h2><p className="text-sm text-ink-2">{reach ? `${many(r.more, "thing")} these accounts may use, nothing of it was seen in this incident` : <>Seen from <span className="num">{moment(d.first_at)}</span> to <span className="num">{moment(d.last_at)}</span></>}</p></div>
        {r !== null && r.more > 0 && <Segmented label="What to show" value={view} onChange={(v) => { setPicked(""); setView(v); }} items={[{ key: "touched", label: <>Confirmed <span className="num font-normal">{sure}</span></> }, { key: "all", label: <>Still in reach <span className="num font-normal">{r.more}</span></> }]} />}
      </header>
      <div className="min-[1400px]:grid min-[1400px]:grid-cols-[minmax(0,1fr)_19rem]"><div className="flex min-w-0 flex-col bg-canvas">
      <Lanes key={String(reach)} label={reach ? "What the accounts can reach" : "With what, to what, and where it went on from there"} lanes={lanes} ties={ties} picked={picked} onPick={setPicked} through />
      <div className="mt-auto" /><Strip stay={Boolean(p)}>{p ? <>
        {p.face ? <PlatformTile name={p.face.platform} type={p.face.type} /> : null}
        <div className="min-w-0 flex-1 basis-60"><p className="truncate font-medium">{p.name}</p><p className="truncate text-sm text-ink-2">{reach || !rules.length ? p.line : `${rules.slice(0, 3).join(", ")}${rules.length > 3 ? ` and ${rules.length - 3} more` : ""}`}</p></div>
        <div className="flex items-center gap-2">{record && <><Button size="sm" onClick={() => setLook(record)}>Quick look</Button><LinkButton size="sm" href={`/graph?focus=${record}`}><GraphIcon />Access graph</LinkButton></>}<IconButton label="Close" onClick={() => setPicked("")}><X /></IconButton></div>
      </> : <>
        {reach ? <><Key heavy>Can change it</Key><Key>Can use or read it</Key>{q.data?.limited && <span className="text-sm text-ink-2">There is more than is shown here</span>}</> : <><Key hot>Critical event</Key><Key>Other events</Key></>}
        {strange.length > 0 && r !== null && <Tip text={strange.slice(0, 20).join(", ")}><span className="text-sm text-ink-2 sm:ml-auto">{strange.length < 3 ? strange.join(" and ") : many(strange.length, "account")} {strange.length > 1 ? "are" : "is"} not in your inventory, so what {strange.length > 1 ? "they" : "it"} can reach is not known</span></Tip>}
      </>}</Strip></div>
      <Impact d={d} t={t} more={r?.more ?? null} onReach={() => { setPicked(""); setView("all"); }} /></div>
      {look && <RecordDrawer id={look} name={p?.name ?? ""} onClose={() => setLook("")} />}
    </section>
  );
}

/** The numbers of the picture, what is held already, and the moves one by one. */
function Impact({ d, t, more, onReach }: { d: IncidentFull; t: ReturnType<typeof touched>; more: number | null; onReach: () => void }) {
  const [all, setAll] = useState(false), moves = d.hops.filter((h) => h.source !== h.target), list = all ? moves : moves.slice(0, 5), sure = t.used + t.hit + t.on;
  const Head = (title: string, end?: React.ReactNode) => <h4 className="flex items-baseline justify-between gap-3 font-medium">{title}<span className="num text-sm font-normal text-ink-2">{end}</span></h4>;
  return (
    <aside aria-label="Impact summary" className="border-t min-[1400px]:border-l min-[1400px]:border-t-0">
      <div className="px-5 py-4"><h3 className="text-md">{d.state === "open" ? "What is affected now" : "What was affected"}</h3>
        <p className="figure mt-3 text-3xl leading-none">{sure}</p><p className="mt-1.5 text-ink-2">with direct evidence: {t.used} compromised, {t.hit + t.on} touched</p>
        <dl className="mt-4 grid grid-cols-2 gap-3 [&>div]:rounded-lg [&>div]:border [&>div]:px-3.5 [&>div]:py-2.5 [&_dt]:text-sm [&_dt]:text-ink-2"><div><dd className="figure text-lg">{t.stopped.length} of {sure}</dd><dt>Contained</dt></div>{more ? <div className="relative transition-colors hover:border-ink-3"><dd className="figure text-lg">{more}</dd><dt><button type="button" onClick={onReach} className="text-left after:absolute after:inset-0">Still in reach, not seen</button></dt></div> : <div><dd className="figure text-lg">{d.alerts.reduce((a, x) => a + x.times, 0).toLocaleString("en-GB")}</dd><dt>Log events</dt></div>}</dl></div>
      <div className="border-t px-5 py-4">{Head("Containment", d.actions.length ? `${d.actions.length - d.left} of ${d.actions.length} mitigations` : undefined)}
        {t.stopped.length ? <ul className="mt-2.5 space-y-2.5">{t.stopped.map((x) => <li key={x.spot.id} className="flex items-start gap-2.5"><Check aria-hidden className="mt-0.5 size-4 shrink-0 text-good-ink" /><span className="min-w-0"><span className="block font-medium leading-snug wrap-anywhere">{x.spot.name}</span><span className="block text-sm text-ink-2">{x.by}</span></span></li>)}</ul> : <p className="mt-1.5 text-ink-2">Nothing in this picture is contained yet.</p>}
        {d.left > 0 && d.state === "open" && <LinkButton size="sm" href={`/incidents/${d.id}?tab=mitigation`} className="mt-4">See the {plural(d.left, "mitigation")} to do</LinkButton>}</div>
      {moves.length > 0 && <div className="border-t px-5 py-4">{Head("From machine to machine", plural(moves.length, "move"))}
        <ol className="mt-2.5 space-y-2.5">{list.map((h, i) => <li key={h.id} className="flex items-start gap-2.5"><span className="num mt-px grid size-5 shrink-0 place-items-center rounded-full bg-sunken text-sm">{i + 1}</span><span className="min-w-0 flex-1"><span className="block font-medium leading-snug wrap-anywhere">{h.source} <span aria-label="to" className="text-ink-3">→</span> {h.target}</span><span className="block text-sm text-ink-2">{[h.at && time(h.at), h.actor && `as ${h.actor}`, h.method].filter(Boolean).join(", ")}</span></span></li>)}</ol>
        {moves.length > 5 && <Button size="sm" look="quiet" className="-ml-2 mt-2" onClick={() => setAll(!all)}>{all ? "Show less" : `Show all ${moves.length}`}</Button>}</div>}
    </aside>
  );
}
