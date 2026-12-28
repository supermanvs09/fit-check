"use client";
import { CrownIcon, GhostIcon, IdentificationCardIcon, WarningDiamondIcon } from "@phosphor-icons/react";
import { UserCog } from "lucide-react";
import { plural } from "@/lib/format";
import { useFilters, useNames } from "@/lib/hooks";
import { FilterBar, ListTable, Look, useList, type Sort } from "@/components/lists";
import { Thing, TypeTag } from "@/components/labels";
import { StatRow } from "@/components/stats";
import { Badge, Page } from "@/components/ui";

type Role = { id: string; display_name: string; platform: string; role_type: string; scope: string | null; is_builtin: boolean; is_admin: boolean; connection_name: string; holders: number; entitlements: number; open_findings: number };
const SORTS: Sort[] = [["", "Most holders", { sort_by: "holders" }], ["name", "Name", { sort_by: "display_name", sort_order: "asc" }], ["few", "Fewest holders", { sort_by: "holders", sort_order: "asc" }]];
export default function Roles() {
  const f = useFilters().data, n = useNames(), list = useList<Role, { total: number; admin: number; unused: number; failing: number; admin_holders: number }>("/roles", { sorts: SORTS, fields: [{ many: true, key: "type", param: "role_type", label: "Type", options: (f?.role_types ?? []).map((t) => [t.type, n.type(t.type)]) }, { key: "admin", label: "Rights", options: [["1", "Administrator roles"], ["0", "All others"]], send: (v) => ({ is_admin: v === "1" }) }, { key: "held", label: "Held by", options: [["1", "Somebody"], ["0", "Nobody"]], send: (v) => ({ has_holders: v === "1" }) }, { key: "open", label: "Something to fix", options: [["1", "Yes"], ["0", "No"]], send: (v) => ({ has_findings: v === "1" }) }] }), c = list.counts;
  return (
    <Page wide title="Roles" about="What people and machines get their rights from.">
      <StatRow label="Roles in numbers" items={[{ key: "t", label: "Roles", value: c?.total ?? "–", icon: IdentificationCardIcon, note: "On all chosen platforms" }, { key: "a", label: "Administrator roles", value: c?.admin ?? "–", icon: CrownIcon, note: c ? `Given ${plural(c.admin_holders, "time")}` : "", href: "/roles?admin=1" }, { key: "u", label: "Held by nobody", value: c?.unused ?? "–", icon: GhostIcon, note: "Can probably go", href: "/roles?held=0" }, { key: "f", label: "Something to fix", value: c?.failing ?? "–", icon: WarningDiamondIcon, note: "They have open findings", href: "/roles?open=1" }]} />
      <FilterBar list={list} placeholder="Role name" />
      <ListTable<Role> list={list} id={(r) => r.id} label="Roles" head={["Role", "Type", "Rights", { label: "Applies to", cut: 2 }, "Holders", { label: "Permissions", cut: 1 }, "To fix"]} look={(r) => <Look id={r.id} name={r.display_name} />} empty={{ title: "No roles yet", text: "They appear after the first read of a connected platform.", icon: UserCog }}
        row={(r) => (
          <>
            <td><Thing id={r.id} name={r.display_name} platform={r.platform} type={r.role_type} line={[r.connection_name, r.is_builtin && "made by the platform"].filter(Boolean).join(", ")} /></td>
            <td><TypeTag type={r.role_type} platform={r.platform} /></td><td>{r.is_admin ? <Badge tone="bad"><CrownIcon aria-hidden />Administrator</Badge> : <span className="text-ink-2">Ordinary</span>}</td>
            <td className="text-ink-2"><span className="block max-w-44 truncate" title={r.scope ?? undefined}>{r.scope ?? "Everywhere"}</span></td><td className="num">{r.holders || <span className="text-ink-3">Nobody</span>}</td><td className="num text-ink-2">{r.entitlements || "–"}</td><td className="num text-ink-2">{r.open_findings || "–"}</td>
          </>)} />
    </Page>
  );
}
