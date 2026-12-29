"use client";
import { BellRingingIcon, ClockIcon, FingerprintIcon, LightningIcon, ShieldWarningIcon, UsersIcon, WarningIcon, WrenchIcon } from "@phosphor-icons/react";
import { Binoculars, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { ago, dateTime, plural } from "@/lib/format";
import { useNames } from "@/lib/hooks";
import type { Hit } from "@/lib/types";
import { PlatformTile } from "@/components/brand";
import { Priority } from "@/components/incident";
import { useDetectionFilters } from "@/components/incident-tables";
import { TypeTag } from "@/components/labels";
import { FilterBar, ListTable, useList } from "@/components/lists";
import { Badge, Dialog, LinkButton, Page, Rows, type Row } from "@/components/ui";

export default function Accounts() {
  const f = useDetectionFilters(), n = useNames(), [open, setOpen] = useState<Hit | null>(null);
  const list = useList<Hit>("/incidents/accounts", { fields: [{ key: "view", label: "Incidents", first: "Open", options: [["all", "Open and resolved"]] }, f.platform] });
  const type = (r: Hit) => r.record?.type ?? (r.is_address ? "address" : null);
  return (
    <Page wide title="Affected identities" about="Every account and address that was part of an incident. Start with the ones on top.">
      <FilterBar list={list} placeholder="Account or address" />
      <ListTable<Hit> list={list} id={(r) => r.name + r.platform} label="Affected identities" head={["Account", "Worst incident", { label: "Events", cut: 2 }, "To do", { label: "Fired last", cut: 1 }, "Last seen"]} empty={{ title: "Nobody is affected", text: "No account is part of an open incident.", icon: ShieldCheck }}
        row={(r) => (
          <>
            <td><div className="flex items-center gap-3"><PlatformTile name={r.record?.platform ?? r.platform} type={type(r)} tip /><div className="min-w-0"><button type="button" onClick={() => setOpen(r)} className="block max-w-64 truncate text-left font-medium hover:underline">{r.name}</button><p className="truncate text-sm text-ink-2">{r.is_address ? "Address" : r.record ? n.type(r.record.type) : "Not in your inventory"}, {n.short(r.platform)}</p></div></div></td>
            <td><span className="flex items-center gap-2.5"><Priority value={r.priority} /><Link href={`/incidents/${r.incident_id}`} className="block max-w-72 truncate hover:underline" title={r.incident_title}>{r.incident_title}</Link>{r.incidents > 1 && <span className="text-ink-2">+{r.incidents - 1}</span>}</span></td>
            <td className="whitespace-nowrap">{r.alerts}{r.critical > 0 && <span className="text-bad-ink">, {r.critical} critical</span>}</td>
            <td>{r.steps_open ? <Badge tone="wait">{plural(r.steps_open, "mitigation")}</Badge> : <span className="text-ink-3">Nothing</span>}</td>
            <td><span className="block max-w-60 truncate text-ink-2">{r.last_rule}</span></td><td className="whitespace-nowrap text-ink-2">{ago(r.last_at)}</td>
          </>)} />
      {open && (
        <Dialog open side onClose={() => setOpen(null)} face={<PlatformTile name={open.record?.platform ?? open.platform} type={type(open)} className="size-12" />} title={open.name} about={open.is_address ? "Address" : open.record ? n.type(open.record.type) : `Account on ${n.platform(open.platform)}`}
          footer={<>{open.record && <LinkButton href={`/investigations?new=${open.record.id}`}><Binoculars />Investigate</LinkButton>}<LinkButton look="primary" href={`/incidents/${open.incident_id}`}>Open the incident</LinkButton></>}>
          <Rows className="gap-y-5 sm:grid-cols-[11rem_1fr]" items={[
            ["Worst incident", <span key="i" className="flex items-start gap-2.5"><Priority value={open.priority} /><Link href={`/incidents/${open.incident_id}`} className="hover:underline">{open.incident_title}</Link></span>, ShieldWarningIcon],
            ...(open.incidents > 1 ? [["All incidents", <span key="a" className="flex flex-wrap gap-x-3">{open.ids.map((x) => <Link key={x} href={`/incidents/${x}`} className="num text-brand-ink hover:underline">{x}</Link>)}</span>, UsersIcon] as Row] : []),
            ["Events", `${open.alerts}, ${open.critical || "none"} critical`, BellRingingIcon], ["Fired last", open.last_rule, LightningIcon], ["Last seen", dateTime(open.last_at), ClockIcon],
            ["To do", open.steps_open ? <Link key="t" href={`/incidents/${open.incident_id}?tab=mitigations`} className="text-brand-ink hover:underline">{plural(open.steps_open, "mitigation")} still open</Link> : "Nothing", WrenchIcon],
            ["In your inventory", open.record ? <span key="r" className="flex flex-wrap items-center gap-2"><Link href={`/records/${open.record.id}`} className="font-medium hover:underline">{open.record.name}</Link><TypeTag type={open.record.type} platform={open.record.platform} />{open.record.is_privileged && <Badge tone="bad">Administrator</Badge>}{!open.record.sure && <span className="basis-full text-sm text-ink-2">Matched by the address or name of the person. Make sure it is the same one.</span>}</span> : open.is_address ? "It is an address, not an account" : `Not found. ${n.platform(open.platform)} may not be connected.`, FingerprintIcon],
            ...(open.record && !open.record.owner_team ? [["Owner", <span key="o" className="text-ink-2">Nobody answers for it yet</span>, WarningIcon] as Row] : []),
          ]} />
        </Dialog>)}
    </Page>
  );
}
