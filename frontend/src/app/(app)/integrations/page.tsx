"use client";
import { ClockIcon, FingerprintIcon, PlugsConnectedIcon, WarningIcon } from "@phosphor-icons/react";
import { MoreHorizontal, Plug, Plus, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";
import { ago, int, plural } from "@/lib/format";
import { useAct, useCan, useConnections, useNames, useParam } from "@/lib/hooks";
import type { Connection } from "@/lib/types";
import { PlatformTile } from "@/components/brand";
import { Connect, GROUP } from "@/components/connect";
import { Score, Status } from "@/components/labels";
import { StatRow } from "@/components/stats";
import { Badge, Button, Empty, IconButton, Input, Load, Menu, Page, Panel, Table, Tabs } from "@/components/ui";

const BAD = ["auth_failed", "unreachable", "error"];
export default function Integrations() {
  const q = useConnections(), n = useNames(), can = useCan(), [add, setAdd] = useParam("add"), [tab, setTab] = useParam("tab", "on"), [text, setText] = useState(""), all = q.data ?? [];
  const read = useAct((c: Connection) => api.post(`/connections/${c.id}/sync`, {}), { done: (_, c) => `${c.display_name} is next in line` }), bad = all.filter((c) => BAD.includes(c.status)).length, part = all.filter((c) => c.status === "degraded").length, last = all.map((c) => c.last_full_sync).filter(Boolean).sort().at(-1);
  const shown = all.filter((c) => `${c.display_name} ${n.platform(c.platform)} ${c.scope_id}`.toLowerCase().includes(text.trim().toLowerCase())), counts = (k: string) => all.filter((c) => c.platform === k).length;
  return (
    <Page wide title="Integrations" about="Where identities are read from. Read-only, on a schedule, and nothing is ever changed there." actions={can("integrations") && <Button look="primary" onClick={() => setAdd("1")}><Plus />Connect a platform</Button>}>
      <StatRow label="Connections in numbers" items={[{ key: "c", label: "Connections", value: q.data ? all.length : "–", icon: PlugsConnectedIcon, note: plural(new Set(all.map((c) => c.platform)).size, "platform") }, { key: "b", label: "Cannot be read", value: q.data ? bad : "–", icon: WarningIcon, note: part ? `${part} more only in part` : "" }, { key: "i", label: "Identities read", value: q.data ? int(all.reduce((a, c) => a + c.identities, 0)) : "–", icon: FingerprintIcon, note: "Machines, not people" }, { key: "l", label: "Last read", value: last ? <span className="text-lg">{ago(last)}</span> : "–", icon: ClockIcon, note: "" }]} />
      <Tabs label="Connected or possible" value={tab} onChange={setTab} items={[{ key: "on", label: "Connected", count: q.data?.length }, { key: "all", label: "Platforms", count: n.meta?.platforms.length }]} />
      {tab === "all" ? (
        <div className="mt-5 space-y-6">{Object.entries(GROUP).map(([g, label]) => <section key={g}><h2 className="mb-2.5 text-md">{label}</h2><ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{n.meta?.platforms.filter((p) => p.group === g).map((p) => <li key={p.key} className="lift flex flex-col rounded-lg border bg-surface p-4"><div className="flex items-start justify-between gap-2"><PlatformTile name={p.key} className="size-11" />{counts(p.key) > 0 && <Badge tone="good">{plural(counts(p.key), "connection")}</Badge>}</div><h3 className="mt-3.5 font-medium">{p.name}</h3><p className="mt-0.5 flex-1 text-sm text-ink-2">{p.about}</p><div className="mt-4 flex items-center gap-2">{can("integrations") && <Button size="sm" onClick={() => setAdd(p.key)}><Plug />{counts(p.key) ? "Add another" : "Connect"}<span className="sr-only"> {p.name}</span></Button>}<span className="ml-auto text-sm text-ink-3">{p.collects ? "Read by this server" : "Read by the collector"}</span></div></li>)}</ul></section>)}</div>
      ) : (
        <>
          <div className="my-3"><Input aria-label="Find a connection" value={text} onChange={(e) => setText(e.target.value)} placeholder="Name or account" className="max-w-xs" /></div>
          <Panel body="p-0"><Load q={q}>{() => !shown.length ? <Empty icon={Plug} title={all.length ? "Nothing matches" : "Nothing connected yet"} action={!all.length && can("integrations") && <Button look="primary" onClick={() => setAdd("1")}>Connect a platform</Button>}>{all.length ? "Try another word." : "Connect the first platform to fill this workspace."}</Empty> : (
            <Table label="Connections" head={["Connection", "Status", "Score", { label: "Identities", cut: 2 }, { label: "Credentials", cut: 1 }, "Open findings", { label: "Last read", cut: 3 }, { label: "", className: "w-14" }]}>{shown.map((c) => (
              <tr key={c.id}><td><span className="flex items-center gap-3"><PlatformTile name={c.platform} tip /><span className="min-w-0"><Link href={`/integrations/${c.id}`} className="block max-w-64 truncate font-medium hover:underline">{c.display_name}</Link><span className="block max-w-64 truncate text-sm text-ink-2">{c.last_error && c.status !== "active" ? c.last_error : `${n.platform(c.platform)}, ${c.scope_id}`}</span></span></span></td>
                <td><Status value={c.last_run?.status === "running" ? "running" : c.last_run?.status === "queued" ? "queued" : c.status} /></td><td><Score value={c.score} /></td><td className="num">{int(c.identities)}{c.people > 0 && <span className="text-ink-3"> and {plural(c.people, "person", "people")}</span>}</td><td className="num text-ink-2">{int(c.credentials)}</td><td className="num">{int(c.open_findings)}</td><td className="whitespace-nowrap text-ink-2">{c.last_full_sync ? ago(c.last_full_sync) : "Not yet"}</td>
                <td className="text-right"><Menu trigger={<IconButton label={`More for ${c.display_name}`}><MoreHorizontal /></IconButton>} items={[{ label: "Open", href: `/integrations/${c.id}` }, { label: "Its findings", href: `/findings?connection=${c.id}` }, ...(can("operate") ? [{ label: "Read it now", icon: <RefreshCw />, disabled: read.isPending, onSelect: () => read.mutate(c) }] : [])]} /></td></tr>))}</Table>)}</Load></Panel>
        </>
      )}
      {add && can("integrations") && n.meta && <Connect start={add} onClose={() => setAdd("")} />}
    </Page>
  );
}
