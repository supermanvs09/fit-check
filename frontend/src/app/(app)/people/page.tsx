"use client";
import { CrownIcon, HourglassIcon, UserPlusIcon, UsersIcon } from "@phosphor-icons/react";
import { UsersRound } from "lucide-react";
import { ago } from "@/lib/format";
import { useFilters } from "@/lib/hooks";
import type { Identity } from "@/lib/types";
import { FilterBar, ListTable, Look, useList, type Sort } from "@/components/lists";
import { Owner, Thing, TypeTag } from "@/components/labels";
import { StatRow } from "@/components/stats";
import { useTrends } from "@/components/trends";
import { Badge, Page, Tabs } from "@/components/ui";

const SORTS: Sort[] = [["", "Name", { sort_by: "display_name", sort_order: "asc" }], ["used", "Last used", { sort_by: "last_active_at" }], ["quiet", "Longest unused", { sort_by: "last_active_at", sort_order: "asc" }]];
export default function People() {
  const f = useFilters().data, move = useTrends(), list = useList<Identity, { total: number; privileged: number; idle: number; new_last_30d: number }>("/identities", { fixed: { identity_class: "human" }, sorts: SORTS, fields: [
    { key: "team", param: "owner_team", label: "Team", options: (f?.owner_teams ?? []).map((t) => [t.type, t.type]) },
    { key: "privileged", label: "Rights", options: [["1", "Administrators"], ["0", "Everybody else"]], send: (v) => ({ is_privileged: v === "1" }) },
    { key: "idle", param: "idle_days", label: "Not used for", options: [["30", "30 days"], ["90", "90 days"], ["180", "180 days"]] },
  ] });
  const c = list.counts, tab = list.params.get("privileged") === "1" ? "privileged" : list.params.get("idle") === "90" ? "idle" : "";
  return (
    <Page wide title="People" about="Accounts of people on your platforms, and what they can reach. Only machines get a score.">
      <StatRow label="People in numbers" items={[{ key: "t", label: "People", value: c?.total ?? "–", icon: UsersIcon, note: "On your platforms", ...move("people") }, { key: "p", label: "Administrators", value: c?.privileged ?? "–", icon: CrownIcon, note: c?.total ? `${Math.round((c.privileged / c.total) * 100)}% of all people` : "", href: "/people?privileged=1" }, { key: "i", label: "Not used for 90 days", value: c?.idle ?? "–", icon: HourglassIcon, note: "Ask if they still need it", href: "/people?idle=90" }, { key: "n", label: "New", value: c?.new_last_30d ?? "–", icon: UserPlusIcon, note: "First seen in the last 30 days" }]} />
      <Tabs label="Which people" value={tab} onChange={(v) => list.set({ privileged: v === "privileged" ? "1" : "", idle: v === "idle" ? "90" : "" })} items={[{ key: "", label: "All", count: c?.total }, { key: "privileged", label: "Administrators", count: c?.privileged }, { key: "idle", label: "Not used for 90 days", count: c?.idle }]} />
      <FilterBar list={list} placeholder="Name or email" />
      <ListTable<Identity> list={list} id={(r) => r.id} label="People" head={["Person", "Account", "Rights", { label: "Team", cut: 2 }, { label: "First seen here", cut: 1 }, "Last used"]} look={(r) => <Look id={r.id} name={r.display_name} />} empty={{ title: "No people yet", text: "Connect a directory such as Entra or Okta to see them.", icon: UsersRound }}
        row={(r) => (
          <>
            <td><Thing id={r.id} name={r.display_name} platform={r.platform} person line={r.connection_name} /></td><td><TypeTag type={r.principal_type} platform={r.platform} /></td>
            <td>{r.is_privileged ? <Badge tone="bad"><CrownIcon aria-hidden />Administrator</Badge> : <span className="text-ink-2">Ordinary</span>}{!r.is_enabled && <Badge className="ml-1.5">Switched off</Badge>}</td>
            <td>{r.owner_team ? <Owner team={r.owner_team} /> : <span className="text-ink-3">–</span>}</td><td className="whitespace-nowrap text-ink-2">{ago(r.first_seen)}</td><td className="whitespace-nowrap text-ink-2">{r.last_active_at ? ago(r.last_active_at) : "Never seen"}</td>
          </>)} />
    </Page>
  );
}
