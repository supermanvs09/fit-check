"use client";
import { ClockIcon, FingerprintIcon, PlugsConnectedIcon, WarningIcon } from "@phosphor-icons/react";
import { MoreHorizontal, Plug, Plus, RefreshCw } from "lucide-react";
import Link from "next/link";
import { api } from "@/lib/api";
import { ago, int, plural } from "@/lib/format";
import { useAct, useCan, useNames, useParam } from "@/lib/hooks";
import type { Connection } from "@/lib/types";
import { PlatformTile } from "@/components/brand";
import { Connect, GROUP } from "@/components/connect";
import { Score, Status } from "@/components/labels";
import { FilterBar, ListTable, useList } from "@/components/lists";
import { StatRow } from "@/components/stats";
import { Badge, Button, IconButton, Menu, Page, Segmented } from "@/components/ui";

type Counts = { total: number; bad: number; part: number; identities: number; last_read: string | null; platforms: { type: string; count: number }[] };
const STATE: [string, string][] = [["bad", "Cannot be read"], ["degraded", "Read in part"], ["active", "Connected"], ["suspended", "Paused"]];
export default function Integrations() {
  const n = useNames(), can = useCan(), [add, setAdd] = useParam("add"), [tab, setTab] = useParam("view", "on");
  const list = useList<Connection, Counts>("/connections", { every: 20_000, fields: [{ many: true, key: "platform", label: "Platform", options: (n.meta?.platforms ?? []).map((p) => [p.key, p.name]) }, { key: "status", label: "Status", options: STATE }] }), c = list.counts, counts = (k: string) => c?.platforms.find((p) => p.type === k)?.count ?? 0;
  const read = useAct((c: Connection) => api.post(`/connections/${c.id}/sync`, {}), { done: (_, c) => `${c.display_name} is next in line` });
  const view = <Segmented label="Connected or possible" value={tab} onChange={setTab} items={[{ key: "on", label: "Connected" }, { key: "all", label: "Platforms" }]} />;
  return (
    <Page wide title="Integrations" about="Where identities are read from. Read-only, on a schedule, and nothing is ever changed there." actions={can("integrations") && <Button look="primary" onClick={() => setAdd("1")}><Plus />Connect a platform</Button>}>
      <StatRow label="Connections in numbers" items={[{ key: "c", label: "Connections", value: c ? int(c.total) : "–", icon: PlugsConnectedIcon, note: plural(c?.platforms.length ?? 0, "platform") }, { key: "b", label: "Cannot be read", value: c ? int(c.bad) : "–", icon: WarningIcon, note: c?.part ? `${int(c.part)} more only in part` : "", href: "/integrations?status=bad" }, { key: "i", label: "Identities read", value: c ? int(c.identities) : "–", icon: FingerprintIcon, note: "Machines, not people" }, { key: "l", label: "Last read", value: c?.last_read ? <span className="text-lg">{ago(c.last_read)}</span> : "–", icon: ClockIcon, note: "" }]} />
      {tab === "all" ? (
        <><div className="mb-4 flex justify-end">{view}</div><div className="space-y-6">{Object.entries(GROUP).map(([g, label]) => <section key={g}><h2 className="mb-2.5 text-md">{label}</h2><ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{n.meta?.platforms.filter((p) => p.group === g).map((p) => <li key={p.key} className="lift flex flex-col rounded-lg border bg-surface p-4"><div className="flex items-start justify-between gap-2"><PlatformTile name={p.key} className="size-11" />{counts(p.key) > 0 && <Badge tone="good">{plural(counts(p.key), "connection")}</Badge>}</div><h3 className="mt-3.5 font-medium">{p.name}</h3><p className="mt-0.5 flex-1 text-sm text-ink-2">{p.about}</p><div className="mt-4 flex items-center gap-2">{can("integrations") && <Button size="sm" onClick={() => setAdd(p.key)}><Plug />{counts(p.key) ? "Add another" : "Connect"}<span className="sr-only"> {p.name}</span></Button>}<span className="ml-auto text-sm text-ink-3">{p.collects ? "Read by this server" : "Read by the collector"}</span></div></li>)}</ul></section>)}</div></>
      ) : (
        <>
          <FilterBar list={list} placeholder="Name or account" extra={view} />
          <ListTable<Connection> list={list} id={(c) => c.id} label="Connections" head={["Connection", "Status", "Score", { label: "Identities", cut: 2 }, { label: "Credentials", cut: 1 }, "Open findings", { label: "Last read", cut: 3 }, { label: "", className: "w-14" }]}
            empty={{ title: "Nothing connected yet", text: "Connect the first platform to fill this workspace.", icon: Plug, action: can("integrations") && <Button look="primary" onClick={() => setAdd("1")}>Connect a platform</Button> }}
            row={(c) => (<><td><span className="flex items-center gap-3"><PlatformTile name={c.platform} tip /><span className="min-w-0"><Link href={`/integrations/${c.id}`} className="block max-w-64 truncate font-medium hover:underline">{c.display_name}</Link><span className="block max-w-64 truncate text-sm text-ink-2">{c.last_error && c.status !== "active" ? c.last_error : `${n.platform(c.platform)}, ${c.scope_id}`}</span></span></span></td>
                <td><Status value={c.last_run?.status === "running" ? "running" : c.last_run?.status === "queued" ? "queued" : c.status} /></td><td><Score value={c.score} /></td><td className="num">{int(c.identities)}{c.people > 0 && <span className="text-ink-3"> and {plural(c.people, "person", "people")}</span>}</td><td className="num text-ink-2">{int(c.credentials)}</td><td className="num">{int(c.open_findings)}</td><td className="whitespace-nowrap text-ink-2">{c.last_full_sync ? ago(c.last_full_sync) : "Not yet"}</td>
                <td className="text-right"><Menu trigger={<IconButton label={`More for ${c.display_name}`}><MoreHorizontal /></IconButton>} items={[{ label: "Open", href: `/integrations/${c.id}` }, { label: "Its findings", href: `/findings?connection=${c.id}` }, ...(can("operate") ? [{ label: "Read it now", icon: <RefreshCw />, disabled: read.isPending, onSelect: () => read.mutate(c) }] : [])]} /></td></>)} />
        </>
      )}
      {add && can("integrations") && n.meta && <Connect start={add} onClose={() => setAdd("")} />}
    </Page>
  );
}
