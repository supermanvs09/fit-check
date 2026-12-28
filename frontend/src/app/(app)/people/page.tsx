"use client";
import { CrownIcon, HourglassIcon, ShieldWarningIcon, UsersIcon } from "@phosphor-icons/react";
import { UsersRound } from "lucide-react";
import { ago, int } from "@/lib/format";
import { useFilters, useNames } from "@/lib/hooks";
import type { Identity } from "@/lib/types";
import { FilterBar, ListTable, Look, useList, type Sort } from "@/components/lists";
import { Owner, Thing, TypeTag } from "@/components/labels";
import { StatRow } from "@/components/stats";
import { useTrends } from "@/components/trends";
import { Badge, Page } from "@/components/ui";

const SORTS: Sort[] = [["", "Name", { sort_by: "display_name", sort_order: "asc" }], ["used", "Last used", { sort_by: "last_active_at" }], ["quiet", "Longest unused", { sort_by: "last_active_at", sort_order: "asc" }]];
export default function People() {
  const f = useFilters().data, n = useNames(), move = useTrends(), list = useList<Identity, { total: number; privileged: number; idle: number; new_last_30d: number; no_mfa: number }>("/identities", { fixed: { identity_class: "human" }, sorts: SORTS, fields: [
    { key: "mfa", label: "Second step", options: [["1", "Set up"], ["0", "Missing"]], send: (v) => ({ mfa: v === "1" }) },
    { key: "privileged", label: "Rights", options: [["1", "Administrators"], ["0", "Everybody else"]], send: (v) => ({ is_privileged: v === "1" }) },
    { key: "idle", param: "idle_days", label: "Not used for", options: [["30", "30 days"], ["90", "90 days"], ["180", "180 days"]] },
    { many: true, key: "team", param: "owner_team", label: "Team", options: (f?.people_teams ?? []).map((t) => [t.type, t.type]) },
    { many: true, key: "type", param: "principal_type", label: "Account", options: (f?.people_types ?? []).map((t) => [t.type, n.type(t.type)]) },
    { key: "tofix", label: "Something to fix", options: [["1", "Yes"], ["0", "No"]], send: (v) => ({ has_findings: v === "1" }) },
    { key: "state", param: "status", label: "Status", options: [["active", "Active"], ["disabled", "Switched off"]] },
    { key: "seen", label: "Ever signed in", options: [["1", "Yes"], ["0", "Never"]], send: (v) => ({ ever_used: v === "1" }) },
  ] });
  const c = list.counts;
  return (
    <Page wide title="People" about="Accounts of people on your platforms, and what they can reach. Only machines get a score.">
      <StatRow label="People in numbers" items={[{ key: "t", label: "People", value: c?.total ?? "–", icon: UsersIcon, note: c ? `${int(c.new_last_30d)} new in 30 days` : "", ...move("people") }, { key: "p", label: "Administrators", value: c?.privileged ?? "–", icon: CrownIcon, note: c?.total ? `${Math.round((c.privileged / c.total) * 100)}% of all people` : "", href: "/people?privileged=1" }, { key: "i", label: "Not used for 90 days", value: c?.idle ?? "–", icon: HourglassIcon, note: "Ask if they still need it", href: "/people?idle=90" }, { key: "m", label: "No second step", value: c?.no_mfa ?? "–", icon: ShieldWarningIcon, note: "A password is all it takes", href: "/people?mfa=0" }]} />
      <FilterBar list={list} placeholder="Name or email" />
      <ListTable<Identity> list={list} id={(r) => r.id} label="People" head={["Person", "Account", "Rights", "Second step", { label: "To fix", cut: 1 }, { label: "Team", cut: 2 }, "Last used"]} look={(r) => <Look id={r.id} name={r.display_name} />} empty={{ title: "No people yet", text: "Connect a directory such as Entra or Okta to see them.", icon: UsersRound }}
        row={(r) => (
          <>
            <td><Thing id={r.id} name={r.display_name} platform={r.platform} person line={r.connection_name} /></td><td><TypeTag type={r.principal_type} platform={r.platform} /></td>
            <td>{r.is_privileged ? <Badge tone="bad"><CrownIcon aria-hidden />Administrator</Badge> : <span className="text-ink-2">Ordinary</span>}{!r.is_enabled && <Badge className="ml-1.5">Switched off</Badge>}</td>
            <td>{r.mfa === null || r.mfa === undefined ? <span className="text-ink-3">Not known</span> : r.mfa ? <span className="text-ink-2">Set up</span> : <Badge tone="bad">Missing</Badge>}</td><td className="num text-ink-2">{r.open_findings || "–"}</td>
            <td>{r.owner_team ? <Owner team={r.owner_team} /> : <span className="text-ink-3">–</span>}</td><td className="whitespace-nowrap text-ink-2">{r.last_active_at ? ago(r.last_active_at) : "Never seen"}</td>
          </>)} />
    </Page>
  );
}
