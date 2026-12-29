"use client";
import { GraphIcon } from "@phosphor-icons/react";
import { Focus, Info, List, Search, Workflow, X } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { ago, plural } from "@/lib/format";
import { useDebounced, useGet, useNames, useParam, useSetParams } from "@/lib/hooks";
import type { Band, Found, Graph, GraphNode } from "@/lib/types";
import { PlatformTile } from "@/components/brand";
import { Score, Thing, TypeTag } from "@/components/labels";
import { ADMIN, spotOf } from "@/components/blast";
import { Key, Lanes, Strip, type Lane, type Tie } from "@/components/lanes";
import { Paths } from "@/components/paths";
import { RecordDrawer } from "@/components/peek";
import { RELATION, SAID } from "@/components/record";
import { Badge, Button, Empty, IconButton, Input, LinkButton, Load, Note, Page, Panel, Segmented, Select, Table } from "@/components/ui";

type Suggestion = { id: string; kind: string; native_type: string; name: string; platform: string; links: number; used_by: number; score: number | null; band: Band | null };

function Find({ big }: { big?: boolean }) {
  const [text, setText] = useState(""), q = useDebounced(text.trim(), 250), set = useSetParams(), n = useNames(), hits = useGet<Found>(q.length > 1 ? "/search" : null, { q }).data?.objects ?? [];
  return (
    <div className={big ? "relative max-w-xl" : "relative w-72 max-w-full"}>
      <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" /><Input aria-label="Find an identity, secret or resource" value={text} onChange={(e) => setText(e.target.value)} placeholder="Identity, secret or resource" className="pl-9" />
      {q.length > 1 && <ul className="absolute inset-x-0 top-full z-30 mt-1.5 max-h-80 overflow-y-auto rounded-md border bg-surface p-1 shadow-lg">{hits.map((h) => <li key={h.id}><button type="button" onClick={() => { set({ focus: h.id }); setText(""); }} className="item flex w-full items-center gap-2.5 rounded-sm px-2 py-1.5 text-left hover:bg-sunken"><PlatformTile name={h.platform} type={h.type} className="size-7" /><span className="min-w-0"><span className="block truncate">{h.name}</span><span className="block truncate text-sm text-ink-3">{n.type(h.type)}, {h.connection_name}</span></span></button></li>)}{!hits.length && <li className="px-2 py-1.5 text-ink-2">Nothing found</li>}</ul>}
    </div>
  );
}
export default function GraphPage() {
  const [focus] = useParam("focus");
  if (focus) return <Around id={focus} key={focus} />;
  return <Page wide title="Access graph" about="Who can use what, and how far it reaches. Look one thing up, or start with what is most dangerous."><Find big /><Paths /><Begin /></Page>;
}
function Begin() {
  const q = useGet<{ suggestions: Suggestion[] }>("/graph");
  return <Panel title="Most connected" about="If one of these is taken over, the most is at stake" className="mt-5" body="p-0"><Load q={q}>{(d) => !d.suggestions.length ? <Empty title="Nothing to draw yet" icon={Workflow} action={<LinkButton href="/integrations">Connect a platform</LinkButton>}>The graph fills with the first read.</Empty> : <Table label="Most connected" head={["Name", { label: "Type", cut: 2 }, "Used by", { label: "Links", cut: 1 }, "Score", { label: "", className: "w-28" }]}>{d.suggestions.map((s) => <tr key={s.id}><td><span className="flex items-center gap-3"><PlatformTile name={s.platform} type={s.native_type} tip /><Link href={`/graph?focus=${s.id}`} className="max-w-[24rem] truncate font-medium hover:underline">{s.name}</Link></span></td><td><TypeTag type={s.native_type} platform={s.platform} /></td><td className="num">{s.used_by || "–"}</td><td className="num text-ink-2">{s.links}</td><td><Score value={s.score} /></td><td className="text-right"><LinkButton size="sm" href={`/graph?focus=${s.id}`}><GraphIcon />Show</LinkButton></td></tr>)}</Table>}</Load></Panel>;
}
/** What stands in which column: how many steps it is away, and on which side. */
function around(g: Graph | undefined, type: (k: string) => string) {
  const nodes = g?.nodes ?? [], edges = g?.edges ?? [], change = new Set(edges.filter((e) => e.attributes?.writes === true).map((e) => e.to)), admin = new Set(edges.filter((e) => e.attributes?.admin === true).map((e) => e.to));
  const title = (k: number) => (k === 0 ? type(nodes.find((x) => x.depth === 0)?.native_type ?? "") : k === -1 ? "Can use it" : k === 1 ? "It can reach" : k < 0 ? `${-k} steps before` : `${k} steps behind`);
  const spot = (x: GraphNode) => { const s = spotOf(x, type(x.native_type)); return { ...s, weight: (s.weight ?? 0) + (change.has(x.id) ? 20 : 0) + (admin.has(x.id) ? 150 : 0), ...(admin.has(x.id) && { hot: true, line: ADMIN }), end: x.score !== null && <Score value={x.score} /> }; };
  return { lanes: [...new Set(nodes.map((x) => x.depth))].sort((a, b) => a - b).map((k): Lane => ({ key: String(k), title: title(k), spots: nodes.filter((x) => x.depth === k).map(spot) })), ties: edges.map((e): Tie => ({ from: e.from, to: e.to, heavy: e.attributes?.writes === true, words: SAID(e) })) };
}
function Around({ id }: { id: string }) {
  const [depth, setDepth] = useParam("depth", "2"), [only, setOnly] = useParam("only"), [view, setView] = useParam("view", "map"), set = useSetParams(), n = useNames(), q = useGet<Graph>("/graph", { focus: id, depth, relation: only }), [picked, setPicked] = useState(""), [open, setOpen] = useState("");
  const g = q.data, me = g?.nodes.find((x) => x.id === id), p = g?.nodes.find((x) => x.id === picked), name = (x: string) => g?.nodes.find((v) => v.id === x)?.name ?? "";
  const { lanes, ties } = useMemo(() => around(q.data, n.type), [q.data, n]);
  const ins = g?.edges.filter((e) => e.to === picked) ?? [], outs = g?.edges.filter((e) => e.from === picked) ?? [];
  return (
    <Page wide back={{ href: "/graph", label: "Access graph" }} face={me && <PlatformTile name={me.platform} type={me.native_type} className="size-12" />} title={me?.name ?? "Access graph"} about={me && <><TypeTag type={me.native_type} platform={me.platform} />. Left: who can use it. Right: what it can reach.</>} actions={<><Find />{me && <Button onClick={() => setOpen(id)}>Quick look</Button>}</>}>
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2.5">
        <span className="flex items-center gap-2.5 text-ink-2">Steps<Segmented label="How many steps away" value={depth} onChange={setDepth} items={["1", "2", "3", "4"].map((k) => ({ key: k, label: k }))} /></span>
        <Select aria-label="Kind of link" value={only} onChange={(e) => setOnly(e.target.value)} className="w-52"><option value="">Every kind of link</option>{Object.entries(RELATION).filter(([k]) => !["involved", "went_to", "acted_on", "came_from"].includes(k)).map(([k, [w]]) => <option key={k} value={k}>{w}</option>)}</Select>
        <span className="ml-auto"><Segmented label="View" value={view} onChange={setView} items={[{ key: "map", label: <span className="flex items-center gap-1.5"><Workflow className="size-4" />Map</span> }, { key: "list", label: <span className="flex items-center gap-1.5"><List className="size-4" />List</span> }]} /></span>
      </div>
      {g?.limited && <Note icon={Info} className="mb-3">There is more than fits here. Choose fewer steps or one kind of link, or click something and centre on it.</Note>}
      <Load q={q}>{(d) => d.nodes.length < 2 ? <Panel><Empty title="No links" icon={Workflow}>{only ? "Not with this kind of link." : "Nothing the platform told us links to this."}</Empty></Panel> : view === "list" ? (
        <Panel body="p-0"><Table label="Links" head={["From", { label: <span className="sr-only">How</span> }, "To", "Last used"]}>{d.edges.map((e, i) => { const a = d.nodes.find((x) => x.id === e.from)!, b = d.nodes.find((x) => x.id === e.to)!; return <tr key={i}><td><Thing id={a.id} name={a.name} platform={a.platform} type={a.native_type} line={n.type(a.native_type)} slim /></td><td className="whitespace-nowrap text-ink-2">{RELATION[e.relation]?.[0]?.toLowerCase()}{e.attributes?.writes === true && <Badge className="ml-2">Can change it</Badge>}</td><td><Thing id={b.id} name={b.name} platform={b.platform} type={b.native_type} line={n.type(b.native_type)} slim /></td><td className="whitespace-nowrap text-ink-2">{e.last_used_at ? ago(e.last_used_at) : "Never seen"}</td></tr>; })}</Table></Panel>
      ) : (
        <section aria-label="Access graph" className="panel overflow-clip rounded-lg border bg-surface">
          <Lanes key={depth + only} label="Who can use it, and what it can reach" lanes={lanes} ties={ties} picked={picked} onPick={setPicked} start={Math.max(0, lanes.findIndex((l) => l.key === "0"))} most={9} />
          <Strip stay={Boolean(p)}>{p ? <>
            <PlatformTile name={p.platform} type={p.native_type} /><div className="min-w-0 flex-1 basis-60"><p className="truncate font-medium">{p.name}</p><p className="truncate text-sm text-ink-2">{[n.type(p.native_type), ins.length && `used by ${ins.length}`, outs.length && `leads to ${outs.length}`, p.more && `${plural(p.more, "more link")} not shown`].filter(Boolean).join(", ")}</p></div>
            <div className="flex items-center gap-2"><Button size="sm" onClick={() => setOpen(p.id)}>Quick look</Button>{p.id !== id && <Button size="sm" onClick={() => set({ focus: p.id })}><Focus />Centre on it</Button>}<IconButton label="Close" onClick={() => setPicked("")}><X /></IconButton></div>
          </> : <><Key heavy>Can change it</Key><Key>Can use or read it</Key><span className="text-sm text-ink-3 sm:ml-auto">{plural(d.nodes.length, "object")}, {plural(d.edges.length, "link")}</span></>}</Strip>
        </section>
      )}</Load>
      {open && <RecordDrawer id={open} name={name(open)} onClose={() => setOpen("")} />}
    </Page>
  );
}
