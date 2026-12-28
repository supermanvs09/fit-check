"use client";
import { DatabaseIcon, GlobeHemisphereWestIcon, LockKeyIcon, UserCircleDashedIcon } from "@phosphor-icons/react";
import { Database } from "lucide-react";
import { human } from "@/lib/format";
import { useFilters, useNames } from "@/lib/hooks";
import { FilterBar, ListTable, Look, useList, type Sort } from "@/components/lists";
import { Owner, Thing, TypeTag } from "@/components/labels";
import { SENSE } from "@/components/record";
import { StatRow } from "@/components/stats";
import { Badge, Page, Tag } from "@/components/ui";

type Resource = { id: string; display_name: string; platform: string; resource_type: string; sensitivity: string | null; is_public: boolean; owner_team: string | null; region: string | null; connection_name: string; reached_by: number };
const SORTS: Sort[] = [["", "Most sensitive", { sort_by: "sensitivity" }], ["reach", "Reached by most", { sort_by: "reached_by" }], ["name", "Name", { sort_by: "display_name", sort_order: "asc" }]];
export default function Resources() {
  const f = useFilters().data, n = useNames(), list = useList<Resource, { total: number; sensitive: number; public: number; unowned: number }>("/resources", { sorts: SORTS, fields: [{ many: true, key: "type", param: "resource_type", label: "Type", options: (f?.resource_types ?? []).map((t) => [t.type, n.type(t.type)]) }, { many: true, key: "sensitivity", label: "Sensitivity", options: Object.entries(SENSE).map(([k, [l]]) => [k, l]) }, { key: "public", label: "Open to the internet", options: [["1", "Yes"], ["0", "No"]], send: (v) => ({ is_public: v === "1" }) }, { many: true, key: "team", param: "owner_team", label: "Owner", options: (f?.resource_teams ?? []).map((t) => [t.type, t.type]) }, { key: "unowned", label: "Has an owner", options: [["0", "Yes"], ["1", "No"]], send: (v) => ({ has_owner: v === "0" }) }, { key: "reached", label: "Reached by", options: [["1", "Something"], ["0", "Nothing"]], send: (v) => ({ is_reached: v === "1" }) }] }), c = list.counts;
  return (
    <Page wide title="Resources" about="Databases, buckets, queues and namespaces, and how many identities can reach each.">
      <StatRow label="Resources in numbers" items={[{ key: "t", label: "Resources", value: c?.total ?? "–", icon: DatabaseIcon, note: "On all chosen platforms" }, { key: "s", label: "Sensitive", value: c?.sensitive ?? "–", icon: LockKeyIcon, note: "Restricted or confidential", href: "/resources?sensitivity=restricted,confidential" }, { key: "p", label: "Open to the internet", value: c?.public ?? "–", icon: GlobeHemisphereWestIcon, note: c?.public ? "Check that this is meant" : "", href: "/resources?public=1" }, { key: "o", label: "Without an owner", value: c?.unowned ?? "–", icon: UserCircleDashedIcon, note: "Nobody to ask", href: "/resources?unowned=1" }]} />
      <FilterBar list={list} placeholder="Name or id" />
      <ListTable<Resource> list={list} id={(r) => r.id} label="Resources" head={["Resource", "Type", "Sensitivity", { label: "Owner", cut: 1 }, "Reached by"]} look={(r) => <Look id={r.id} name={r.display_name} />} empty={{ title: "No resources yet", text: "They appear after the first read of a connected platform.", icon: Database }}
        row={(r) => (
          <>
            <td><Thing id={r.id} name={r.display_name} platform={r.platform} type={r.resource_type} line={[r.connection_name, r.region].filter(Boolean).join(", ")} /></td>
            <td><TypeTag type={r.resource_type} platform={r.platform} /></td><td><span className="flex flex-wrap gap-1.5">{r.sensitivity ? <Tag hue={SENSE[r.sensitivity]?.[1]}>{SENSE[r.sensitivity]?.[0] ?? human(r.sensitivity)}</Tag> : <span className="text-ink-3">Not known</span>}{r.is_public && <Badge tone="bad">Open to the internet</Badge>}</span></td>
            <td><Owner team={r.owner_team} /></td><td className="num">{r.reached_by || <span className="text-ink-3">Nothing</span>}</td>
          </>)} />
    </Page>
  );
}
