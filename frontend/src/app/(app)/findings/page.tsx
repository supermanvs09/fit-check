"use client";
import { CheckCircleIcon, FireIcon, LightningIcon, ListChecksIcon, SirenIcon } from "@phosphor-icons/react";
import { CalendarClock, ShieldCheck, UserCheck, Wrench } from "lucide-react";
import { useState } from "react";
import { ago, date, human, int } from "@/lib/format";
import { useCan, useFilters, useNames, useParam } from "@/lib/hooks";
import type { Finding, FindingCounts } from "@/lib/types";
import { FindingActDialog, FindingDrawer, PlanDialog, type FindingAct } from "@/components/finding";
import { QuickDialog } from "@/components/quick";
import { Owner, Severity, SEVS, Status, Thing } from "@/components/labels";
import { FilterBar, ListTable, PickBar, useList, usePicked, type Sort } from "@/components/lists";
import { StatRow } from "@/components/stats";
import { useTrends } from "@/components/trends";
import { Badge, Button, LinkButton, Page } from "@/components/ui";

const SORTS: Sort[] = [["", "Highest risk", { sort_by: "risk" }], ["new", "Newest", { sort_by: "first_seen" }], ["old", "Open longest", { sort_by: "first_seen", sort_order: "asc" }], ["name", "Name", { sort_by: "subject", sort_order: "asc" }]];
export default function Findings() {
  const move = useTrends(), n = useNames(), f = useFilters().data, can = useCan(), [open, setOpen] = useParam("open"), [act, setAct] = useState<FindingAct | "plan" | "quick" | "">(""), [guided, setGuided] = useState<string[] | null>(null), list = useList<Finding, FindingCounts>("/posture/findings", { tally: (c) => ({ status: { "": c.open, suppressed: c.suppressed, accepted: c.accepted } }), sorts: SORTS, fields: [
    { key: "status", label: "Status", first: "Open", options: [["suppressed", "Paused"], ["accepted", "Risk accepted"]] }, { many: true, key: "severity", label: "Severity", options: SEVS.map((s) => [s, human(s)]) }, { many: true, key: "pillar", label: "Area", options: (n.meta?.pillars ?? []).map((p) => [p.code, p.name]) }, { many: true, key: "category", label: "Topic", options: (n.meta?.categories ?? []).map((c) => [c.code, c.name]) },
    { many: true, key: "team", param: "owner_team", label: "Owner", options: (f?.owner_teams ?? []).map((t) => [t.type, t.type]) }, { key: "fix", label: "Has a fix", options: [["1", "Yes"], ["0", "No"]], send: (v) => ({ has_plan: v === "1" }) }, { key: "quick", label: "Fix in one click", options: [["1", "Possible"], ["0", "Not possible"]], send: (v) => ({ one_click: v === "1" }) }, { many: true, key: "on", param: "subject_type", label: "Found on", options: Object.entries(n.meta?.subject_types ?? {}).map(([k, v]) => [k, v[1]]) }, { key: "mine", label: "Assigned to", options: [["me", "Me"]], param: "assigned_to" },
    ] });
  const c = list.counts, tab = list.params.get("status") ?? "", [picked, setPicked] = usePicked(list.key), rows = list.rows.filter((r) => picked.includes(r.id));
  return (
    <Page wide title="Findings" about="Everything that should be fixed, most dangerous first. A fix raises the score.">
      <StatRow label="Findings in numbers" items={[{ key: "o", label: "Open", value: c?.open ?? "–", icon: ListChecksIcon, note: c ? `${int(c.new_last_7d)} new in 7 days` : "", ...move("findings", "down") }, { key: "c", label: "Critical", value: c?.critical ?? "–", icon: SirenIcon, note: "Fix these now", href: "/findings?severity=critical", ...move("critical", "down", "var(--sev-critical)") }, { key: "h", label: "High", value: c?.high ?? "–", icon: FireIcon, note: "Fix these next", href: "/findings?severity=high", ...move("high", "down", "var(--sev-high)") }, { key: "r", label: "Fixed", value: c?.resolved ?? "–", icon: CheckCircleIcon, note: c ? `${int(c.resolved_last_7d)} in 7 days` : "", href: "/fixed" }]} />
      <FilterBar list={list} placeholder="Identity, finding or number" />
      <ListTable<Finding> list={list} id={(r) => r.id} name={(r) => `${r.rule_name} on ${r.subject_name}`} label="Findings" picked={can("write") && tab !== "resolved" ? picked : undefined} onPick={setPicked} head={["Finding", "Severity", "Found on", { label: "Owner", cut: 1 }, { label: tab === "resolved" ? "Fixed" : tab === "suppressed" ? "Until" : "Since", cut: 2 }, "Fix"]} empty={{ title: tab ? "None" : "Nothing to fix", text: tab === "accepted" ? "Risks that somebody accepted, with the reason, are listed here." : tab === "suppressed" ? "Findings somebody paused come back on their day." : "Every guardrail is met." }}
        row={(r) => (
          <>
            <td><button type="button" onClick={() => setOpen(r.id)} className="block max-w-[17rem] truncate text-left font-medium hover:underline" title={r.rule_name}>{r.rule_name}</button><p className="max-w-[17rem] truncate text-sm text-ink-2" title={r.detail ?? undefined}>{r.detail}</p></td>
            <td><Severity value={r.severity} /></td><td><Thing id={r.subject_id} name={r.subject_name} platform={r.platform} type={r.type} line={r.connection_name} slim /></td>
            <td><Owner team={r.owner_team} /></td><td className="whitespace-nowrap text-ink-2">{tab === "resolved" ? ago(r.resolved_at) : tab === "suppressed" ? date(r.suppressed_until) : ago(r.first_seen)}</td>
            <td className="whitespace-nowrap">{r.plan ? <LinkButton size="sm" look="quiet" href={`/plans/${r.plan.id}`} className="-ml-2"><Status value={r.plan.status} /></LinkButton> : tab === "resolved" ? <Badge tone="good">Fixed</Badge> : <Button size="sm" onClick={() => setOpen(r.id)} aria-label={`Fix${r.one_click ? " in one click" : ""}: ${r.rule_name} on ${r.subject_name}`}>{r.one_click && <LightningIcon weight="fill" className="text-brand-ink" />}Fix</Button>}</td>
          </>)} />
      <PickBar n={picked.length} clear={() => setPicked([])} label="With the chosen findings">
        {tab ? <Button size="sm" look="primary" onClick={() => setAct("reopen")}>Open again</Button> : <>{rows.some((r) => r.one_click) && <Button size="sm" look="primary" onClick={() => setAct("quick")}><LightningIcon weight="fill" />Fix in one click</Button>}<Button size="sm" look={rows.some((r) => r.one_click) ? "quiet" : "primary"} onClick={() => setAct("plan")}><Wrench />{rows.some((r) => r.one_click) ? "Guided fixes" : "Make fixes"}</Button><Button size="sm" look="quiet" onClick={() => setAct("assign")}><UserCheck />Assign</Button><Button size="sm" look="quiet" onClick={() => setAct("pause")}><CalendarClock />Pause</Button><Button size="sm" look="quiet" onClick={() => setAct("accept")}><ShieldCheck />Accept the risk</Button></>}
      </PickBar>
      {act === "quick" && <QuickDialog ids={picked} onClose={() => setAct("")} onGuided={(ids) => { setGuided(ids); setAct("plan"); }} />}
      {act === "plan" && <PlanDialog ids={guided ?? picked} subjects={new Set(rows.filter((r) => (guided ?? picked).includes(r.id)).map((r) => r.subject_id)).size} name={rows.find((r) => (guided ?? picked).includes(r.id))?.subject_name} onClose={() => { setAct(""); setGuided(null); }} />}
      {act && act !== "plan" && act !== "quick" && <FindingActDialog ids={picked} act={act} onClose={() => { setAct(""); setPicked([]); }} />}
      {open && <FindingDrawer id={open} onClose={() => setOpen("")} />}
    </Page>
  );
}
