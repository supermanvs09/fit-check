"use client";
import { Binoculars, Plus } from "lucide-react";
import Link from "next/link";
import { ago, dayMonth } from "@/lib/format";
import { useCan, useParam } from "@/lib/hooks";
import type { Case } from "@/lib/types";
import { PlatformStack } from "@/components/brand";
import { CaseDialog } from "@/components/case-form";
import { Severity, Status, VERDICT, Who } from "@/components/labels";
import { FilterBar, ListTable, useList } from "@/components/lists";
import { Button, Page, Tabs } from "@/components/ui";


export default function Investigations() {
  const can = useCan()("write"), [start, setStart] = useParam("new"), list = useList<Case>("/investigations", { fields: [{ key: "status", label: "Status", options: [] }] });
  return (
    <Page wide title="Investigations" about="One place for a suspicion: who is involved, what happened when, what they could reach and what you found." actions={can && <Button look="primary" onClick={() => setStart("1")}><Plus />Open an investigation</Button>}>
      <Tabs label="Which investigations" value={list.params.get("status") ?? ""} onChange={(v) => list.set({ status: v })} items={[{ key: "", label: "All" }, { key: "open", label: "Open" }, { key: "contained", label: "Contained" }, { key: "closed", label: "Closed" }]} />
      <FilterBar list={list} placeholder="Words or identity" />
      <ListTable<Case> list={list} id={(r) => r.id} label="Investigations" head={["Investigation", "Severity", "Status", "Identities", { label: "Period", cut: 1 }, { label: "Lead", cut: 3 }, { label: "Last change", cut: 2 }]} empty={{ title: "No investigations", text: "Open one when an alert or a behaviour needs more than a quick look.", icon: Binoculars, action: can && <Button onClick={() => setStart("1")}>Open an investigation</Button> }}
        row={(r) => (
          <>
            <td><Link href={`/investigations/${r.id}`} className="block max-w-[20rem] truncate font-medium hover:underline">{r.title}</Link><p className="text-sm text-ink-2">Number {r.number}{r.verdict && `, ${VERDICT[r.verdict]?.toLowerCase()}`}</p></td><td><Severity value={r.severity} /></td><td><Status value={r.status} /></td>
            <td><span className="flex items-center gap-2"><PlatformStack names={[...new Set(r.subjects.map((s) => s.platform))]} /><span className="max-w-44 truncate">{r.subjects.length === 1 ? r.subjects[0].name : `${r.subjects.length} identities`}</span></span></td><td className="whitespace-nowrap text-ink-2">{dayMonth(r.window_from)} to {dayMonth(r.window_to)}</td><td><Who value={r.lead} /></td><td className="whitespace-nowrap text-ink-2">{ago(r.updated_at)}</td>
          </>)} />
      {start && can && <CaseDialog start={start} onClose={() => setStart("")} />}
    </Page>
  );
}
