"use client";
import { ArrowRightIcon, CheckCircleIcon, FingerprintIcon, LightningIcon, MagnifyingGlassIcon, PlugsConnectedIcon, ArrowsClockwiseIcon } from "@phosphor-icons/react";
import { MoreHorizontal, Pause, Play, Plug, Plus, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { ago, int, percent } from "@/lib/format";
import { useAct, useCan, useNames, useParam } from "@/lib/hooks";
import type { Connection, Platform } from "@/lib/types";
import { PlatformTile } from "@/components/brand";
import { Connect, GROUP, PlatformSheet } from "@/components/connect";
import { Score, Status } from "@/components/labels";
import { FilterBar, ListTable, useList } from "@/components/lists";
import { Reads } from "@/components/reads";
import { StatRow } from "@/components/stats";
import { Badge, Button, Empty, IconButton, Input, Menu, Page, Panel, Segmented, Tip } from "@/components/ui";

type Counts = { total: number; bad: number; part: number; paused: number; identities: number; last_read: string | null; reads: { all: number; good: number }; platforms: { type: string; count: number }[] };
const STATE: [string, string][] = [["bad", "Cannot be read"], ["degraded", "Read in part"], ["active", "Working"], ["suspended", "Paused"]];
export default function Integrations() {
  const n = useNames(), can = useCan(), [add, setAdd] = useParam("add"), [tab, setTab] = useParam("view", "on"), [open, setOpen] = useParam("platform_info");
  const list = useList<Connection, Counts>("/connections", { every: 20_000, fields: [{ many: true, key: "platform", label: "Platform", options: (n.meta?.platforms ?? []).map((p) => [p.key, p.name]) }, { key: "status", label: "Status", options: STATE }], tally: (c) => ({ status: { "": c.total, bad: c.bad, degraded: c.part, suspended: c.paused, active: c.total - c.bad - c.part - c.paused } }) }), c = list.counts, count = (k: string) => c?.platforms.find((p) => p.type === k)?.count ?? 0;
  const read = useAct((c: Connection) => api.post(`/connections/${c.id}/sync`, {}), { done: (_, c) => `${c.display_name} is next in line` }), pause = useAct((v: { c: Connection; paused: boolean }) => api.patch(`/connections/${v.c.id}`, { paused: v.paused }), { done: (_, v) => (v.paused ? "Paused" : "It is read on schedule again") });
  const works = c ? c.total - c.bad - c.part - c.paused : 0, all = n.meta?.platforms ?? [], shown = n.of(open), trouble = list.rows.filter((x) => ["auth_failed", "unreachable", "error", "degraded"].includes(x.status)).slice(0, 4);
  return (
    <Page wide title="Integrations" about="The platforms your identities are read from. Reading never changes anything there." actions={<><Segmented label="Your connections or everything that can be connected" value={tab} onChange={setTab} items={[{ key: "on", label: "Your connections" }, { key: "all", label: "Catalogue" }]} />{can("integrations") && <Button look="primary" onClick={() => setAdd("1")}><Plus />Connect a platform</Button>}</>}>
      {tab === "all" ? <Catalogue all={all} count={count} open={(p) => setOpen(p.key)} /> : (
        <>
          <StatRow label="Connections in numbers" items={[
            { key: "w", label: "Working", value: c ? <>{int(works)}<span className="text-lg text-ink-3"> of {int(c.total)}</span></> : "–", icon: CheckCircleIcon, note: c && (c.bad ? `${int(c.bad)} cannot be read` : c.part ? `${int(c.part)} read in part` : c.paused ? `${int(c.paused)} paused` : "All of them") },
            { key: "p", label: "Platforms", value: c ? <>{int(all.filter((p) => count(p.key)).length)}<span className="text-lg text-ink-3"> of {int(all.length)}</span></> : "–", icon: PlugsConnectedIcon, note: "See the catalogue", href: "/integrations?view=all" },
            { key: "i", label: "Identities read", value: c ? int(c.identities) : "–", icon: FingerprintIcon, note: "Without people" },
            { key: "r", label: "Good reads", value: c?.reads.all ? percent(Math.floor((c.reads.good / c.reads.all) * 1000) / 10) : "–", icon: ArrowsClockwiseIcon, note: c?.reads.all ? `Of ${int(c.reads.all)} in 7 days` : "None in 7 days" },
          ]} />
          {!list.filtered && trouble.length > 0 && (
            <Panel className="mb-6" title={<span className="flex items-center gap-2">Needs attention<Badge tone="bad">{(c?.bad ?? 0) + (c?.part ?? 0)}</Badge></span>} body="p-0">
              <ul className="divide-y border-t">{trouble.map((x) => <li key={x.id} className="group relative flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5 transition-colors hover:bg-soft"><PlatformTile name={x.platform} /><div className="min-w-0 flex-1 basis-64"><p className="flex flex-wrap items-center gap-x-2.5 gap-y-1"><span className="font-medium">{x.display_name}</span><Status value={x.status} /></p><p className="text-sm text-ink-2 wrap-anywhere">{x.last_error}. Last read {ago(x.last_full_sync)}.</p></div><Link href={`/integrations/${x.id}`} className="flex items-center gap-1 text-sm font-medium text-brand-ink after:absolute after:inset-0">{can("integrations") ? "Repair" : "Look"}<span className="sr-only"> {x.display_name}</span><ArrowRightIcon aria-hidden className="size-4 transition-transform group-hover:translate-x-0.5" /></Link></li>)}</ul>
            </Panel>
          )}
          <FilterBar list={list} placeholder="Name or account" />
          <ListTable<Connection> list={list} id={(c) => c.id} label="Connections" head={["Connection", "Status", { label: "Last reads", cut: 4 }, { label: "Score", cut: 2 }, "Identities", "Findings", { label: "One click", cut: 1 }, { label: "Next read", cut: 3 }, { label: "", className: "w-14" }]}
            empty={{ title: "Nothing connected yet", text: "Connect the first platform to fill this workspace.", icon: Plug, action: can("integrations") && <Button look="primary" onClick={() => setAdd("1")}>Connect a platform</Button> }}
            row={(c) => { const busy = ["running", "queued"].includes(c.last_run?.status ?? ""); return (<><td><span className="flex items-center gap-3"><PlatformTile name={c.platform} tip /><span className="min-w-0"><Link href={`/integrations/${c.id}`} className="block max-w-56 truncate font-medium hover:underline">{c.display_name}</Link><span className="block max-w-56 truncate text-sm text-ink-2" title={c.scope_id}>{n.short(c.platform)}, {c.scope_id}</span></span></span></td>
              <td><Status value={busy ? c.last_run!.status : c.status} /></td><td><Reads items={c.recent} /></td><td><Score value={c.score} /></td><td className="num">{int(c.identities)}</td><td className="num">{c.open_findings ? <Link href={`/findings?connection=${c.id}`} className="hover:underline">{int(c.open_findings)}</Link> : "0"}</td>
              <td>{c.one_click ? <Tip text="Findings can be fixed in one click"><span tabIndex={0} role="img" aria-label="One-click fixes are on" className="grid size-6 place-items-center rounded-sm bg-good-soft text-good-ink"><LightningIcon weight="fill" className="size-3.5" /></span></Tip> : n.meta?.one_click[c.platform] ? <span className="text-ink-3">Off</span> : <span className="text-ink-3">–</span>}</td>
              <td className="whitespace-nowrap text-ink-2">{busy ? "Now" : c.status === "suspended" ? "Paused" : c.read_elsewhere ? "By discovery" : !c.next_read ? "Not yet" : +new Date(c.next_read) - +new Date() < 60_000 ? "Soon" : ago(c.next_read)}</td>
              <td className="text-right"><Menu trigger={<IconButton label={`More for ${c.display_name}`}><MoreHorizontal /></IconButton>} items={[{ label: "Open", href: `/integrations/${c.id}` }, { label: "Its identities", href: `/identities?connection=${c.id}` }, { label: "Its findings", href: `/findings?connection=${c.id}` }, ...(can("operate") && !c.read_elsewhere ? [null, { label: "Read it now", icon: <RefreshCw />, disabled: read.isPending || busy || c.status === "suspended", onSelect: () => read.mutate(c) }] : []), ...(can("integrations") && !c.read_elsewhere ? [c.status === "suspended" ? { label: "Go on reading", icon: <Play />, onSelect: () => pause.mutate({ c, paused: false }) } : { label: "Pause", icon: <Pause />, onSelect: () => pause.mutate({ c, paused: true }) }] : [])]} /></td></>); }} />
        </>
      )}
      {shown && !add && <PlatformSheet p={shown} n={count(shown.key)} can={can("integrations")} onClose={() => setOpen("")} onConnect={() => setAdd(shown.key)} />}
      {add && can("integrations") && n.meta && <Connect start={add} onClose={() => { setAdd(""); setOpen(""); }} />}
    </Page>
  );
}
/** Everything that can be connected, by kind. A card opens what the platform needs and what is read there. */
const KIND: Record<string, string> = { cloud: "Cloud", directory: "Directories", workload: "Workloads", delivery: "Delivery", data: "Data" };
function Catalogue({ all, count, open }: { all: Platform[]; count: (k: string) => number; open: (p: Platform) => void }) {
  const [q, setQ] = useState(""), [group, setGroup] = useState(""), n = useNames(), word = q.trim().toLowerCase(), hit = all.filter((p) => `${p.name} ${p.short} ${p.about} ${p.reads.join(" ")}`.toLowerCase().includes(word)), order = Object.keys(GROUP), shown = hit.filter((p) => !group || p.group === group).sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
  const side = [["", "Everything", hit.length] as const, ...Object.keys(GROUP).map((k) => [k, KIND[k], hit.filter((p) => p.group === k).length] as const)];
  return (
    <>
      <div className="mb-5 flex flex-wrap items-center gap-2"><Input type="search" icon={MagnifyingGlassIcon} aria-label="Find a platform" placeholder="Find a platform or what is read there" value={q} onChange={(e) => setQ(e.target.value)} className="w-full md:w-80" />
        <div role="group" aria-label="Kind" className="flex flex-wrap gap-1.5">{side.map(([k, l, x]) => <button key={k} type="button" aria-pressed={group === k} onClick={() => setGroup(k)} className={cn("btn inline-flex h-9 items-center gap-1.5 rounded-md border px-3 font-medium transition-colors max-md:h-10", group === k ? "border-line-strong bg-active" : "bg-surface text-ink-2 hover:border-line-strong hover:text-ink")}>{l}<span className="num text-sm font-normal text-ink-2">{x}</span></button>)}</div></div>
      {!shown.length ? <Panel><Empty title="No platform fits" icon={Plug}>Try another word, or look at everything.</Empty></Panel> : (
        <ul aria-label="Platforms" className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(min(100%,16.5rem),1fr))]">{shown.map((p) => (
          <li key={p.key} className="lift group relative flex flex-col rounded-lg border bg-surface p-5">
            <div className="flex items-start justify-between gap-2"><PlatformTile name={p.key} className="size-11" />{count(p.key) > 0 && <Badge tone="good"><CheckCircleIcon weight="fill" aria-hidden />{count(p.key) === 1 ? "Connected" : `${int(count(p.key))} connected`}</Badge>}</div>
            <h2 className="mt-4 text-base font-medium"><button type="button" onClick={() => open(p)} className="text-left after:absolute after:inset-0">{p.name}</button></h2><p className="text-sm text-ink-3">{GROUP[p.group]}</p><p className="mt-2 flex-1 text-ink-2">{p.about}</p>
            <p className="mt-4 flex items-center gap-4 border-t pt-3.5 text-sm text-ink-2">{n.meta?.one_click[p.key] ? <span className="flex items-center gap-1"><LightningIcon aria-hidden weight="fill" className="size-3.5 text-brand-ink" />One-click fixes</span> : <span>Guided fixes</span>}<ArrowRightIcon aria-hidden className="ml-auto size-4 text-ink-3 transition-transform group-hover:translate-x-0.5 group-hover:text-ink" /></p>
          </li>))}</ul>)}
    </>
  );
}
