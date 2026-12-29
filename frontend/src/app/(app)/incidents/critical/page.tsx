"use client";
import { ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { dateTime, plural } from "@/lib/format";
import { useNames } from "@/lib/hooks";
import type { CriticalFired } from "@/lib/types";
import { PlatformTile } from "@/components/brand";
import { Detail, Priority, STAGE, Technique } from "@/components/incident";
import { useDetectionFilters } from "@/components/incident-tables";
import { FilterBar, ListTable, useList } from "@/components/lists";
import { Dialog, LinkButton, Page } from "@/components/ui";

export default function Critical() {
  const f = useDetectionFilters(), n = useNames(), [open, setOpen] = useState<CriticalFired | null>(null);
  const list = useList<CriticalFired>("/incidents/critical", { fields: [f.stage, f.platform, { key: "days", label: "Period", first: "30 days", options: [["1", "Today"], ["7", "7 days"], ["90", "90 days"], ["365", "A year"]] }] });
  return (
    <Page wide title="Critical activity" about="Every event of the highest severity, the latest first, whether it became part of an incident or not.">
      <FilterBar list={list} placeholder="Event, account or machine" />
      <ListTable<CriticalFired> list={list} id={(r) => r.id} label="Critical activity" head={["What happened", "Account", { label: "Machine or target", cut: 2 }, { label: "Technique", cut: 1 }, "Incident", "Time"]} empty={{ title: "Nothing critical", text: "Nothing of the highest severity in this period.", icon: ShieldCheck }}
        row={(r) => { const e = r.entities; return (
          <>
            <td><div className="flex items-center gap-3"><PlatformTile name={r.platform} tip /><div className="min-w-0"><button type="button" onClick={() => setOpen(r)} className="block max-w-80 truncate text-left font-medium hover:underline">{r.rule_name}</button><p className="truncate text-sm text-ink-2">{(STAGE[r.stage] ?? STAGE[""])[0]}{r.times > 1 && `, ${plural(r.times, "time")}`}</p></div></div></td>
            <td><span className="block max-w-44 truncate">{r.actor ?? "–"}</span></td><td><span className="block max-w-56 truncate text-ink-2">{e.from && e.to && e.from !== e.to ? `${e.from} → ${e.to}` : e.to ?? e.target ?? e.user ?? "–"}</span></td><td><Technique a={r} bare /></td>
            <td>{r.incident_id && r.incident_priority ? <span className="flex items-center gap-2"><Priority value={r.incident_priority} /><Link href={`/incidents/${r.incident_id}`} className="num whitespace-nowrap hover:underline" title={r.incident_title ?? undefined}>{r.incident_id}</Link></span> : <span className="text-ink-3">In none</span>}</td><td className="num whitespace-nowrap text-ink-2">{dateTime(r.last_at)}</td>
          </>); }} />
      {open && <Dialog open side onClose={() => setOpen(null)} face={<PlatformTile name={open.platform} className="size-12" />} title={open.rule_name} about={open.incident_title ? `Part of ${open.incident_id}: ${open.incident_title}` : "Not part of an incident"} footer={open.incident_id && <LinkButton look="primary" href={`/incidents/${open.incident_id}`}>Open the incident</LinkButton>}><Detail a={open} names={n.platform} /></Dialog>}
    </Page>
  );
}
