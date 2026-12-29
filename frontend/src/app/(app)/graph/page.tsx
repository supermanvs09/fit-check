"use client";
import { GraphIcon } from "@phosphor-icons/react";
import { Focus, Info, List, Search, Workflow, X } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";
import { ago, plural } from "@/lib/format";
import { useDebounced, useGet, useNames, useParam, useSetParams } from "@/lib/hooks";
import type { Band, Found, Graph } from "@/lib/types";
import { PlatformTile } from "@/components/brand";
import { Score, Thing, TypeTag } from "@/components/labels";
import { RecordDrawer } from "@/components/peek";
import { RELATION } from "@/components/record";
import { Badge, Button, Empty, IconButton, Input, LinkButton, Load, Note, Page, Panel, Segmented, Select, Skeleton, Table } from "@/components/ui";

const Canvas = dynamic(() => import("@/components/graph").then((m) => m.Canvas), { ssr: false, loading: () => <Skeleton className="size-full rounded-none" /> });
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
  return <Page wide title="Access graph" about="Start with one identity, secret or resource, and see who can use it and what it can reach."><Find big /><Begin /></Page>;
}
function Begin() {
  const q = useGet<{ suggestions: Suggestion[] }>("/graph");
  return <Panel title="Most connected" about="If one of these is taken over, the most is at stake" className="mt-5" body="p-0"><Load q={q}>{(d) => !d.suggestions.length ? <Empty title="Nothing to draw yet" icon={Workflow} action={<LinkButton href="/integrations">Connect a platform</LinkButton>}>The graph fills with the first read.</Empty> : <Table label="Most connected" head={["Name", { label: "Type", cut: 2 }, "Used by", { label: "Links", cut: 1 }, "Score", { label: "", className: "w-28" }]}>{d.suggestions.map((s) => <tr key={s.id}><td><span className="flex items-center gap-3"><PlatformTile name={s.platform} type={s.native_type} tip /><Link href={`/graph?focus=${s.id}`} className="max-w-[24rem] truncate font-medium hover:underline">{s.name}</Link></span></td><td><TypeTag type={s.native_type} platform={s.platform} /></td><td className="num">{s.used_by || "–"}</td><td className="num text-ink-2">{s.links}</td><td><Score value={s.score} /></td><td className="text-right"><LinkButton size="sm" href={`/graph?focus=${s.id}`}><GraphIcon />Show</LinkButton></td></tr>)}</Table>}</Load></Panel>;
}
function Around({ id }: { id: string }) {
  const [depth, setDepth] = useParam("depth", "2"), [only, setOnly] = useParam("only"), [view, setView] = useParam("view", "map"), set = useSetParams(), n = useNames(), q = useGet<Graph>("/graph", { focus: id, depth, relation: only }), [picked, setPicked] = useState(""), [open, setOpen] = useState("");
  const g = q.data, me = g?.nodes.find((x) => x.id === id), p = g?.nodes.find((x) => x.id === picked), name = (x: string) => g?.nodes.find((v) => v.id === x)?.name ?? "";
  const ins = g?.edges.filter((e) => e.to === picked) ?? [], outs = g?.edges.filter((e) => e.from === picked) ?? [];
  return (
    <Page wide back={{ href: "/graph", label: "Access graph" }} face={me && <PlatformTile name={me.platform} type={me.native_type} className="size-12" />} title={me?.name ?? "Access graph"} about={me && <span className="flex flex-wrap items-center gap-2.5"><TypeTag type={me.native_type} platform={me.platform} /><span>Left: who can use it. Right: what it can reach.</span></span>} actions={<><Find />{me && <Button onClick={() => setOpen(id)}>Quick look</Button>}</>}>
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2.5">
        <span className="flex items-center gap-2.5 text-ink-2">Steps<Segmented label="How many steps away" value={depth} onChange={setDepth} items={["1", "2", "3", "4"].map((k) => ({ key: k, label: k }))} /></span>
        <Select aria-label="Kind of link" value={only} onChange={(e) => setOnly(e.target.value)} className="w-52"><option value="">Every kind of link</option>{Object.entries(RELATION).filter(([k]) => !["involved", "went_to", "acted_on", "came_from"].includes(k)).map(([k, [w]]) => <option key={k} value={k}>{w}</option>)}</Select>
        <span className="ml-auto"><Segmented label="View" value={view} onChange={setView} items={[{ key: "map", label: <span className="flex items-center gap-1.5"><Workflow className="size-4" />Map</span> }, { key: "list", label: <span className="flex items-center gap-1.5"><List className="size-4" />List</span> }]} /></span>
      </div>
      {g?.limited && <Note icon={Info} className="mb-3">There is more than fits here. Choose fewer steps or one kind of link, or click something and centre on it.</Note>}
      <Load q={q}>{(d) => d.nodes.length < 2 ? <Panel><Empty title="No links" icon={Workflow}>{only ? "Not with this kind of link." : "Nothing the platform told us links to this."}</Empty></Panel> : view === "list" ? (
        <Panel body="p-0"><Table label="Links" head={["From", { label: <span className="sr-only">How</span> }, "To", "Last used"]}>{d.edges.map((e, i) => { const a = d.nodes.find((x) => x.id === e.from)!, b = d.nodes.find((x) => x.id === e.to)!; return <tr key={i}><td><Thing id={a.id} name={a.name} platform={a.platform} type={a.native_type} line={n.type(a.native_type)} slim /></td><td className="whitespace-nowrap text-ink-2">{RELATION[e.relation]?.[0]?.toLowerCase()}{e.attributes?.writes === true && <Badge className="ml-2">Can change it</Badge>}</td><td><Thing id={b.id} name={b.name} platform={b.platform} type={b.native_type} line={n.type(b.native_type)} slim /></td><td className="whitespace-nowrap text-ink-2">{e.last_used_at ? ago(e.last_used_at) : "Never seen"}</td></tr>; })}</Table></Panel>
      ) : (
        <div className="relative h-[min(68vh,44rem)] min-h-[26rem] overflow-hidden rounded-lg border bg-canvas">
          <Canvas g={d} picked={picked} onPick={setPicked} />
          {p && (
            <section aria-label={p.name} className="absolute inset-x-3 bottom-3 max-h-[55%] overflow-y-auto rounded-lg border bg-surface p-4 shadow-lg sm:inset-x-auto sm:bottom-auto sm:right-3 sm:top-3 sm:max-h-[calc(100%-1.5rem)] sm:w-80">
              <div className="flex items-start gap-3"><PlatformTile name={p.platform} type={p.native_type} /><div className="min-w-0 flex-1"><p className="break-words font-medium">{p.name}</p><p className="text-sm text-ink-2">{n.type(p.native_type)}</p></div><IconButton label="Close" onClick={() => setPicked("")} className="-mr-1.5 -mt-1.5"><X /></IconButton></div>
              <div className="mt-3 flex flex-wrap gap-2"><Button size="sm" onClick={() => setOpen(p.id)}>Quick look</Button>{p.id !== id && <Button size="sm" onClick={() => set({ focus: p.id })}><Focus />Centre on it</Button>}</div>
              {p.more > 0 && <p className="mt-3 text-sm text-ink-2">{plural(p.more, "more link")} not shown.</p>}
              {([[ins, 1, "from"], [outs, 0, "to"]] as const).map(([list, way, side]) => list.length > 0 && <div key={side} className="mt-4"><p className="text-sm text-ink-3">{way ? "Comes in" : "Goes out"}</p><ul className="mt-1.5 space-y-2">{list.slice(0, 12).map((e, i) => <li key={i} className="text-sm leading-snug"><span className="text-ink-2">{RELATION[e.relation]?.[way]}</span> <button type="button" onClick={() => setPicked(e[side])} className="break-all font-medium hover:underline">{name(e[side])}</button>{!way && e.attributes?.writes === true && <span className="text-ink-2"> and change it</span>}</li>)}{list.length > 12 && <li className="text-sm text-ink-3">and {list.length - 12} more</li>}</ul></div>)}
            </section>
          )}
        </div>
      )}</Load>
      {view === "map" && g && g.nodes.length > 1 && <p className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1 text-sm text-ink-2"><span>{plural(g.nodes.length, "object")}, {plural(g.edges.length, "link")}</span><span className="flex items-center gap-2"><span aria-hidden className="h-[2.5px] w-6 bg-line-strong" />Can change it</span><span className="flex items-center gap-2"><span aria-hidden className="h-px w-6 bg-line-strong" />Can use or read it</span></p>}
      {open && <RecordDrawer id={open} name={name(open)} onClose={() => setOpen("")} />}
    </Page>
  );
}
