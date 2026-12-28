"use client";
import { CalendarCheckIcon, CheckCircleIcon, ListChecksIcon, WarningDiamondIcon } from "@phosphor-icons/react";
import { CheckCircle2 } from "lucide-react";
import { ago, days, human, int } from "@/lib/format";
import { useFilters, useNames, useParam } from "@/lib/hooks";
import type { Finding, FindingCounts } from "@/lib/types";
import { FindingDrawer } from "@/components/finding";
import { Owner, Severity, SEVS, Thing } from "@/components/labels";
import { FilterBar, ListTable, useList, type Sort } from "@/components/lists";
import { StatRow } from "@/components/stats";
import { Badge, LinkButton, Page } from "@/components/ui";

const SORTS: Sort[] = [["", "Fixed last", { sort_by: "resolved_at" }], ["risk", "Highest risk", { sort_by: "risk" }], ["name", "Name", { sort_by: "subject", sort_order: "asc" }]];
const span = (r: Finding) => (r.resolved_at ? days(Math.max(0, Math.round((+new Date(r.resolved_at) - +new Date(r.first_seen)) / 86_400_000))) : "–");
/** What was wrong and is not any more. A finding only gets here when a read of the platform shows that it is gone. */
export default function Fixed() {
  const n = useNames(), f = useFilters().data, [open, setOpen] = useParam("open"), list = useList<Finding, FindingCounts>("/posture/findings", { fixed: { status: "resolved" }, sorts: SORTS, fields: [
    { many: true, key: "severity", label: "Severity", options: SEVS.map((s) => [s, human(s)]) }, { many: true, key: "pillar", label: "Area", options: (n.meta?.pillars ?? []).map((p) => [p.code, p.name]) }, { many: true, key: "category", label: "Topic", options: (n.meta?.categories ?? []).map((c) => [c.code, c.name]) }, { many: true, key: "team", param: "owner_team", label: "Owner", options: (f?.owner_teams ?? []).map((t) => [t.type, t.type]) }] }), c = list.counts;
  return (
    <Page wide title="Fixed" about="What was wrong and is not any more. A read of the platform proved each one.">
      <StatRow label="Fixed in numbers" items={[{ key: "f", label: "Fixed", value: c?.resolved ?? "–", icon: CheckCircleIcon, note: "Since the first read" }, { key: "w", label: "In the last 7 days", value: c?.resolved_last_7d ?? "–", icon: CalendarCheckIcon, note: "Gone in the last read" }, { key: "o", label: "Still open", value: c?.open ?? "–", icon: ListChecksIcon, note: c ? `${int(c.new_last_7d)} new in 7 days` : "", href: "/findings" }, { key: "c", label: "Critical and open", value: c?.critical ?? "–", icon: WarningDiamondIcon, note: "Fix these now", href: "/findings?severity=critical" }]} />
      <FilterBar list={list} placeholder="Identity, finding or number" />
      <ListTable<Finding> list={list} id={(r) => r.id} label="Fixed findings" head={["Finding", "Severity", "Found on", { label: "Owner", cut: 1 }, { label: "Was open for", cut: 2 }, "Fixed", "How"]} empty={{ title: "Nothing fixed yet", text: "A finding moves here when the next read shows that it is gone.", icon: CheckCircle2 }}
        row={(r) => (
          <>
            <td><button type="button" onClick={() => setOpen(r.id)} className="block max-w-[17rem] truncate text-left font-medium hover:underline" title={r.rule_name}>{r.rule_name}</button><p className="max-w-[17rem] truncate text-sm text-ink-2" title={r.detail ?? undefined}>{r.detail}</p></td>
            <td><Severity value={r.severity} /></td><td><Thing id={r.subject_id} name={r.subject_name} platform={r.platform} type={r.type} line={r.connection_name} slim /></td><td><Owner team={r.owner_team} /></td><td className="whitespace-nowrap text-ink-2">{span(r)}</td><td className="whitespace-nowrap text-ink-2">{ago(r.resolved_at)}</td>
            <td className="whitespace-nowrap">{r.plan ? <LinkButton size="sm" look="quiet" className="-ml-2" href={`/plans/${r.plan.id}`}>Fix {r.plan.number}</LinkButton> : <Badge tone="good">On the platform</Badge>}</td>
          </>)} />
      {open && <FindingDrawer id={open} onClose={() => setOpen("")} />}
    </Page>
  );
}
