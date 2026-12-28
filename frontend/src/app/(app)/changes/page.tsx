"use client";
import { ArrowsClockwiseIcon, KeyholeIcon, PlusCircleIcon, TrashIcon } from "@phosphor-icons/react";
import { History } from "lucide-react";
import Link from "next/link";
import { dateTime, human } from "@/lib/format";
import { useNames } from "@/lib/hooks";
import type { Change } from "@/lib/types";
import { FilterBar, ListTable, useList } from "@/components/lists";
import { Thing, Who } from "@/components/labels";
import { ChangeKind, Diff } from "@/components/record";
import { StatRow } from "@/components/stats";
import { Page, Tabs } from "@/components/ui";

const CLASS: Record<string, string> = { principal: "Identity", credential: "Credential", access_role: "Role", directory_group: "Group", role_assignment: "Role given", entitlement: "Permission", binding: "Trust or workload", resource: "Resource" };
export default function Changes() {
  const n = useNames(), list = useList<Change>("/changes", { fields: [{ key: "class", param: "object_class", label: "What", options: Object.entries(CLASS) }, { key: "days", label: "Within", options: [["1", "24 hours"], ["7", "7 days"], ["30", "30 days"], ["90", "90 days"]] }] }), kind = list.params.get("kind") ?? "";
  const shown = useList<Change, { total: number; created: number; modified: number; deleted: number; access: number }>("/changes", { fields: [...list.fields, { key: "kind", param: "change_type", label: "Kind", options: [] }] }), c = shown.counts;
  return (
    <Page wide title="Changes" about="Every complete read is compared with the one before. What is different is written here and kept.">
      <StatRow label="Changes in numbers" items={[{ key: "c", label: "Added", value: c?.created ?? "–", icon: PlusCircleIcon, note: "In 30 days" }, { key: "m", label: "Changed", value: c?.modified ?? "–", icon: ArrowsClockwiseIcon, note: "In 30 days" }, { key: "d", label: "Removed", value: c?.deleted ?? "–", icon: TrashIcon, note: "In 30 days" }, { key: "a", label: "Rights and trust", value: c?.access ?? "–", icon: KeyholeIcon, note: "Changes to what somebody may do" }]} />
      <Tabs label="Which changes" value={kind} onChange={(v) => list.set({ kind: v })} items={[{ key: "", label: "All" }, { key: "created", label: "Added" }, { key: "modified", label: "Changed" }, { key: "deleted", label: "Removed" }]} />
      <FilterBar list={list} placeholder="Name" />
      <ListTable<Change> list={shown} id={(r) => String(r.id)} label="Changes" head={["What", "Kind", "Before and after", { label: "By", cut: 1 }, "Seen"]} empty={{ title: "No changes yet", text: "The first read only takes stock. From the second one on, differences appear here.", icon: History }}
        row={(c) => (
          <>
            <td className="align-top"><Thing id={["principal", "credential", "access_role", "directory_group", "resource"].includes(c.object_class) && c.change_type !== "deleted" ? c.object_id : c.principal_id} name={c.display_name || c.principal_name || "Unnamed"} platform={c.platform} type={c.type} line={`${n.type(c.type) || CLASS[c.object_class] || human(c.object_class)}, ${c.connection_name}`} /></td>
            <td className="align-top"><ChangeKind value={c.change_type} /></td><td className="align-top"><Diff c={c} />{c.display_name && c.object_class !== "principal" && c.principal_name && c.principal_name !== c.display_name && <p className="mt-1 text-sm text-ink-2">On <Link href={`/records/${c.principal_id}`} className="underline">{c.principal_name}</Link></p>}</td>
            <td className="align-top"><span className="flex max-w-52"><Who value={c.actor} none="Not known" /></span></td><td className="whitespace-nowrap align-top text-ink-2">{dateTime(c.detected_at)}</td>
          </>)} />
    </Page>
  );
}
