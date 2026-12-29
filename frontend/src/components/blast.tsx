"use client";
import { DesktopTowerIcon, GlobeSimpleIcon, GraphIcon, TargetIcon, UserIcon } from "@phosphor-icons/react";
import { X } from "lucide-react";
import { useMemo, useState } from "react";
import { country, plural } from "@/lib/format";
import { useGet, useNames, useParam } from "@/lib/hooks";
import type { Graph, GraphNode, IncidentFull } from "@/lib/types";
import { PlatformTile } from "./brand";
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
/** The events, turned into where it came from, who was used and what was touched. Only what was seen. */
function touched(d: IncidentFull, type: (k: string) => string) {
  const from = new Map<string, Spot>(), who = new Map<string, Spot>(), hit = new Map<string, Spot>(), ties = new Map<string, Tie>(), events = new Map<string, string[]>(), been = new Set<string>();
  const acts = new Set(d.alerts.map((a) => a.actor?.toLowerCase())), ips = new Set(d.accounts.filter((a) => a.kind === "ip").map((a) => a.name.toLowerCase()));
  const tie = (a: string, b: string, hot: boolean, words: [string, string]) => { const k = `${a}>${b}`, old = ties.get(k); if (old) old.hot ||= hot; else ties.set(k, { from: a, to: b, hot, words }); };
  const note = (id: string, rule: string, hot: boolean, s?: Spot) => { events.set(id, [...(events.get(id) ?? []), rule]); if (s && hot) { s.hot = true; } if (s) s.weight = (s.weight ?? 0) + (hot ? 10 : 1); };
  for (const x of d.accounts) if (x.kind !== "ip") who.set(x.name.toLowerCase(), { id: `who/${x.name.toLowerCase()}`, name: x.name, kind: "account", face: x.record?.sure ? { platform: x.record.platform, type: x.record.type } : undefined, sign: UserIcon, line: x.record?.sure ? type(x.record.type) : "Account", weight: 0 });
  for (const a of d.alerts) {
    const e = a.entities ?? {}, hot = a.severity === "critical", name = a.actor?.toLowerCase() ?? "", me = ips.has(name) ? undefined : who.get(name); let start = "";
    // A machine the attack had already reached is not where it came from.
    if (e.from ? !been.has(e.from.toLowerCase()) : Boolean(e.ip)) {
      const k = (e.from ?? e.ip!).toLowerCase(); start = `from/${k}`;
      if (!from.has(k)) from.set(k, { id: start, name: e.from ?? e.ip!, kind: e.from ? "machine" : "address", sign: e.from ? DesktopTowerIcon : GlobeSimpleIcon, line: [e.from ? e.ip : "Address", e.country && country(e.country)].filter(Boolean).join(", ") || "Machine", weight: 0 });
      note(start, a.rule_name, false, from.get(k));
    }
    if (me) { note(me.id, a.rule_name, hot, me); me.hot = false; if (start) tie(start, me.id, false, ["Used from here", "It came from here"]); }
    const goals: [string, Spot][] = [];
    if (e.to) goals.push([e.to, { id: `to/${e.to.toLowerCase()}`, name: e.to, kind: "machine", sign: DesktopTowerIcon }]);
    if (e.target) goals.push([e.target, { id: `at/${e.target.toLowerCase()}`, name: e.target, kind: "other thing", sign: TargetIcon }]);
    if (e.user && e.user.toLowerCase() !== name) { const u = who.get(e.user.toLowerCase()); if (u && acts.has(e.user.toLowerCase())) { if (me) tie(me.id, u.id, hot, ["Taken over with it", "It was taken over by this"]); } else goals.push([e.user, { id: `user/${e.user.toLowerCase()}`, name: e.user, kind: "account", sign: UserIcon }]); }
    for (const [, s] of goals) { const x = hit.get(s.id) ?? s; hit.set(s.id, x); note(s.id, a.rule_name, hot, x); if (me || start) tie(me?.id ?? start, s.id, hot, [a.rule_name, a.rule_name]); }
    if (e.to) been.add(e.to.toLowerCase());
  }
  for (const s of who.values()) { const l = events.get(s.id); if (l) s.line = plural(l.length, "event"); }
  // Somebody in the list of accounts to whom something was done, but who did nothing, was touched.
  for (const [k, s] of who) if (hit.has(`user/${k}`) || !events.has(s.id)) who.delete(k);
  for (const s of hit.values()) { const l = [...new Set(events.get(s.id))]; s.line = l.length === 1 ? l[0] : plural(events.get(s.id)!.length, "event"); }
  // The first address already leads there through an account.
  const list = [...ties.values()].filter((t) => !(t.from.startsWith("from/") && !t.to.startsWith("who/") && [...ties.values()].some((x) => x.to === t.to && x.from.startsWith("who/") && ties.has(`${t.from}>${x.from}`))));
  const lanes: Lane[] = [{ key: "from", title: "Came from", spots: [...from.values()] }, { key: "who", title: "Accounts used", spots: [...who.values()] }, { key: "hit", title: "Touched", spots: [...hit.values()] }].filter((l) => l.spots.length);
  return { lanes, ties: list, events, machines: [...hit.values()].filter((s) => s.kind === "machine").length };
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
  const all = useMemo(() => new Map(lanes.flatMap((l) => l.spots.map((s) => [s.id, s]))), [lanes]), p = all.get(picked), rules = [...new Set(t.events.get(picked))];
  const record = reach ? picked : d.accounts.find((a) => p?.id === `who/${a.name.toLowerCase()}` && a.record)?.record?.id, size = (k: string) => t.lanes.find((l) => l.key === k)?.spots.length ?? 0, rest = size("hit") - t.machines;
  const says = [size("who") && `${many(size("who"), "account")} used`, t.machines && `${many(t.machines, "machine")} reached`, rest > 0 && `${many(rest, "other thing")} touched`].filter(Boolean).join(", ");
  return (
    <section aria-label="Blast radius" className="panel overflow-clip rounded-lg border bg-surface">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b px-5 py-3.5">
        <div className="min-w-0 flex-1 basis-64"><h2 className="text-md">{reach ? "What the attacker could still reach" : "What the attack touched"}</h2><p className="text-sm text-ink-2">{reach ? `${many(r.more, "thing")} these accounts may use, nothing of it was seen in this incident` : says}</p></div>
        {r !== null && r.more > 0 && <Segmented label="What to show" value={view} onChange={(v) => { setPicked(""); setView(v); }} items={[{ key: "touched", label: "Touched" }, { key: "all", label: <>Still in reach <span className="num font-normal">{r.more}</span></> }]} />}
      </header>
      <Lanes key={String(reach)} label={reach ? "What the accounts can reach" : "From where, with which account, to what"} lanes={lanes} ties={ties} picked={picked} onPick={setPicked} through />
      <Strip stay={Boolean(p)}>{p ? <>
        {p.face ? <PlatformTile name={p.face.platform} type={p.face.type} /> : null}
        <div className="min-w-0 flex-1 basis-60"><p className="truncate font-medium">{p.name}</p><p className="truncate text-sm text-ink-2">{reach || !rules.length ? p.line : `${rules.slice(0, 3).join(", ")}${rules.length > 3 ? ` and ${rules.length - 3} more` : ""}`}</p></div>
        <div className="flex items-center gap-2">{record && <><Button size="sm" onClick={() => setLook(record)}>Quick look</Button><LinkButton size="sm" href={`/graph?focus=${record}`}><GraphIcon />Access graph</LinkButton></>}<IconButton label="Close" onClick={() => setPicked("")}><X /></IconButton></div>
      </> : <>
        {reach ? <><Key heavy>Can change it</Key><Key>Can use or read it</Key>{q.data?.limited && <span className="text-sm text-ink-2">There is more than is shown here</span>}</> : <><Key hot>Critical event</Key><Key>Other events</Key></>}
        {strange.length > 0 && r !== null && <Tip text={strange.slice(0, 20).join(", ")}><span className="text-sm text-ink-2 sm:ml-auto">{strange.length < 3 ? strange.join(" and ") : many(strange.length, "account")} {strange.length > 1 ? "are" : "is"} not in your inventory, so what {strange.length > 1 ? "they" : "it"} can reach is not known</span></Tip>}
      </>}</Strip>
      {look && <RecordDrawer id={look} name={p?.name ?? ""} onClose={() => setLook("")} />}
    </section>
  );
}
