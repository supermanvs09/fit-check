"use client";
import { CheckCircleIcon, FireIcon, ListChecksIcon, SirenIcon } from "@phosphor-icons/react";
import { Layers, List } from "lucide-react";
import { useState } from "react";
import { ago, date, human, int } from "@/lib/format";
import { useCan, useFilters, useFor, useNames, useParam } from "@/lib/hooks";
import type { Cause, Finding, FindingCounts } from "@/lib/types";
import { Causes, Next, Work, type Does } from "@/components/causes";
import { FindingDrawer } from "@/components/finding";
import { Owner, Severity, SEVS, Thing } from "@/components/labels";
import { FilterBar, ListTable, useList, type Narrow, type Sort } from "@/components/lists";
import { StatRow } from "@/components/stats";
import { useTrends } from "@/components/trends";
import { Empty, Load, Page, Pager, Panel, Segmented } from "@/components/ui";

const SORTS: Sort[] = [["", "Highest risk", { sort_by: "risk" }], ["new", "Newest", { sort_by: "first_seen" }], ["old", "Open longest", { sort_by: "first_seen", sort_order: "asc" }], ["name", "Name", { sort_by: "subject", sort_order: "asc" }]];
const BY_CAUSE: Sort[] = [["", "Highest risk", { sort_by: "risk" }], ["most", "Most findings", { sort_by: "count" }], ["new", "Newest", { sort_by: "newest" }], ["name", "Name", { sort_by: "name", sort_order: "asc" }]];
const tally = (c: FindingCounts) => ({ status: { "": c.open, suppressed: c.suppressed, accepted: c.accepted } });
export default function Findings() {
  const move = useTrends(), n = useNames(), f = useFilters().data, can = useCan()("write"), [open, setOpen] = useParam("open"), [view] = useParam("view", "causes"), [act, setAct] = useState<Does | "">(""), each = view === "each";
  const fields: Narrow[] = [
    { key: "status", label: "Status", first: "Open", options: [["suppressed", "Paused"], ["accepted", "Risk accepted"]] }, { many: true, key: "severity", label: "Severity", options: SEVS.map((s) => [s, human(s)]) }, { many: true, key: "pillar", label: "Area", options: (n.meta?.pillars ?? []).map((p) => [p.code, p.name]) }, { many: true, key: "category", label: "Topic", options: (n.meta?.categories ?? []).map((c) => [c.code, c.name]) },
    { many: true, key: "team", param: "owner_team", label: "Owner", options: (f?.owner_teams ?? []).map((t) => [t.type, t.type]) }, { key: "fix", label: "Has a fix", options: [["1", "Yes"], ["0", "No"]], send: (v) => ({ has_plan: v === "1" }) }, { key: "quick", label: "Fix in one click", options: [["1", "Possible"], ["0", "Not possible"]], send: (v) => ({ one_click: v === "1" }) }, { many: true, key: "on", param: "subject_type", label: "Found on", options: Object.entries(n.meta?.subject_types ?? {}).map(([k, v]) => [k, v[1]]) }, { key: "mine", label: "Assigned to", options: [["me", "Me"]], param: "assigned_to" },
  ];
  const causes = useList<Cause, FindingCounts>(each ? null : "/posture/findings/causes", { tally, fields, sorts: BY_CAUSE, size: 50 }), list = useList<Finding, FindingCounts>(each ? "/posture/findings" : null, { tally, fields, sorts: SORTS }), now = each ? list : causes;
  const c = now.counts ?? list.counts ?? causes.counts, tab = now.params.get("status") ?? "", [picked, setPicked] = useFor<Finding[]>(now.key, []), ids = picked.map((r) => r.id);
  const empty = { title: tab ? "None" : "Nothing to fix", text: tab === "accepted" ? "Risks that somebody accepted, with the reason, are listed here." : tab === "suppressed" ? "Findings somebody paused come back on their day." : "Every guardrail is met." };
  return (
    <Page wide title="Findings" about="Everything that should be fixed, most dangerous first. A fix raises the score."
      actions={<Segmented label="View" value={each ? "each" : "causes"} onChange={(v) => now.set({ view: v === "each" ? v : "", sort: "" })} items={[{ key: "causes", label: <span className="flex items-center gap-1.5"><Layers className="size-4" />By cause</span> }, { key: "each", label: <span className="flex items-center gap-1.5"><List className="size-4" />One by one</span> }]} />}>
      <StatRow label="Findings in numbers" items={[{ key: "o", label: "Open", value: c?.open ?? "–", icon: ListChecksIcon, note: c ? `${int(c.new_last_7d)} new in 7 days` : "", ...move("findings", "down") }, { key: "c", label: "Critical", value: c?.critical ?? "–", icon: SirenIcon, note: "Fix these now", href: "/findings?severity=critical", ...move("critical", "down", "var(--sev-critical)") }, { key: "h", label: "High", value: c?.high ?? "–", icon: FireIcon, note: "Fix these next", href: "/findings?severity=high", ...move("high", "down", "var(--sev-high)") }, { key: "r", label: "Fixed", value: c?.resolved ?? "–", icon: CheckCircleIcon, note: c ? `${int(c.resolved_last_7d)} in 7 days` : "", href: "/fixed" }]} />
      <FilterBar list={now} placeholder="Identity, finding or number" />
      {!each ? (
        <Panel body="p-0"><Load q={causes.q}>{(d) => !d.data.length ? <Empty title={causes.filtered ? "Nothing matches" : empty.title}>{causes.filtered ? "Try fewer filters or another word." : empty.text}</Empty> : (
          <>
            <Causes key={causes.key} rows={d.data} query={{ ...causes.query, page: undefined, page_size: undefined }} tab={tab} pick={can ? { rows: picked, set: setPicked } : undefined} onOpen={setOpen} onFix={(rows) => { setPicked(rows); setAct(rows.some((r) => r.one_click) ? "quick" : "plan"); }} />
            <Pager at={d.pagination} onChange={(p) => { causes.set({ page: p > 1 ? String(p) : "" }); document.getElementById("main")?.scrollTo({ top: 0 }); }} />
          </>)}</Load></Panel>
      ) : (
        <ListTable<Finding> list={list} id={(r) => r.id} name={(r) => `${r.rule_name} on ${r.subject_name}`} label="Findings" picked={can ? ids : undefined} onPick={(v) => setPicked([...picked.filter((r) => v.includes(r.id)), ...list.rows.filter((r) => v.includes(r.id) && !ids.includes(r.id))])} head={["Finding", "Severity", "Found on", { label: "Owner", cut: 1 }, { label: tab === "suppressed" ? "Until" : "Since", cut: 2 }, "Fix"]} empty={empty}
          row={(r) => (
            <>
              <td><button type="button" onClick={() => setOpen(r.id)} className="block max-w-[17rem] truncate text-left font-medium hover:underline" title={r.rule_name}>{r.rule_name}</button><p className="max-w-[17rem] truncate text-sm text-ink-2" title={r.detail ?? undefined}>{r.detail}</p></td>
              <td><Severity value={r.severity} /></td><td><Thing id={r.subject_id} name={r.subject_name} platform={r.platform} type={r.type} line={r.connection_name} slim /></td>
              <td><Owner team={r.owner_team} /></td><td className="whitespace-nowrap text-ink-2">{tab === "suppressed" ? date(r.suppressed_until) : ago(r.first_seen)}</td>
              <td className="whitespace-nowrap"><Next r={r} tab={tab} onOpen={() => setOpen(r.id)} /></td>
            </>)} />
      )}
      <Work rows={picked} act={act} setAct={setAct} clear={() => setPicked([])} tab={tab} />
      {open && <FindingDrawer id={open} onClose={() => setOpen("")} />}
    </Page>
  );
}
