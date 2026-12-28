"use client";
import { UsersRound } from "lucide-react";
import { plural } from "@/lib/format";
import { FilterBar, ListTable, Look, useList, type Sort } from "@/components/lists";
import { Thing } from "@/components/labels";
import { Page } from "@/components/ui";

type Group = { id: string; display_name: string; platform: string; connection_name: string; members: number; roles: number };
const SORTS: Sort[] = [["", "Most members", { sort_by: "members" }], ["roles", "Most roles", { sort_by: "roles" }], ["name", "Name", { sort_by: "display_name", sort_order: "asc" }]];
export default function Groups() {
  const list = useList<Group>("/groups", { sorts: SORTS, fields: [{ key: "roles", label: "Gives roles", options: [["1", "Yes"], ["0", "No"]], send: (v) => ({ has_roles: v === "1" }) }, { key: "empty", label: "Members", options: [["1", "With members"], ["0", "Empty"]], send: (v) => ({ has_members: v === "1" }) }] });
  return (
    <Page wide title="Groups" about="Groups of your directories. A role given to a group belongs to every member.">
      <FilterBar list={list} placeholder="Group name" />
      <ListTable<Group> list={list} id={(r) => r.id} label="Groups" head={["Group", { label: "Connection", cut: 1 }, "Members", "Roles"]} look={(r) => <Look id={r.id} name={r.display_name} />} empty={{ title: "No groups yet", text: "Directories such as Entra and Okta have them.", icon: UsersRound }}
        row={(r) => <><td><Thing id={r.id} name={r.display_name} platform={r.platform} type="group" /></td><td className="text-ink-2">{r.connection_name}</td><td className="num">{plural(r.members, "member")}</td><td className="num text-ink-2">{r.roles ? plural(r.roles, "role") : "–"}</td></>} />
    </Page>
  );
}
