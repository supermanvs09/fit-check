"use client";
import { CrownIcon } from "@phosphor-icons/react";
import { UserCog, UsersRound } from "lucide-react";
import { plural } from "@/lib/format";
import { useFilters, useNames, useParam } from "@/lib/hooks";
import { FilterBar, ListTable, Look, useList, type Sort } from "@/components/lists";
import { Thing, TypeTag } from "@/components/labels";
import { Badge, Page, Tabs } from "@/components/ui";

type Role = { id: string; display_name: string; platform: string; role_type: string; scope: string | null; is_builtin: boolean; is_admin: boolean; connection_name: string; holders: number; rules: number; open_findings: number };
type Group = { id: string; display_name: string; platform: string; connection_name: string; members: number; roles: number };
const SORTS: Sort[] = [["", "Most holders", { sort_by: "holders" }], ["name", "Name", { sort_by: "display_name", sort_order: "asc" }], ["few", "Fewest holders", { sort_by: "holders", sort_order: "asc" }]];
export default function Roles() {
  const [tab] = useParam("tab"), list = useList("/roles", {});
  return (
    <Page wide title="Roles and groups" about="What people and machines get their rights from.">
      <Tabs label="Roles or groups" value={tab} onChange={(v) => { list.set({ tab: v, q: "", type: "", admin: "", sort: "" }); }} items={[{ key: "", label: "Roles" }, { key: "groups", label: "Groups" }]} />
      {tab === "groups" ? <Groups /> : <RoleList />}
    </Page>
  );
}
function RoleList() {
  const f = useFilters().data, n = useNames(), list = useList<Role>("/roles", { sorts: SORTS, fields: [{ key: "type", param: "role_type", label: "Type", options: (f?.role_types ?? []).map((t) => [t.type, n.type(t.type)]) }, { key: "admin", label: "Rights", options: [["1", "Administrator roles"], ["0", "All others"]], send: (v) => ({ is_admin: v === "1" }) }] });
  return (
    <>
      <FilterBar list={list} placeholder="Role name" />
      <ListTable<Role> list={list} id={(r) => r.id} label="Roles" head={["Role", "Type", { label: "Applies to", cut: 2 }, "Holders", { label: "Rules", cut: 1 }, "To fix"]} look={(r) => <Look id={r.id} name={r.display_name} />} empty={{ title: "No roles yet", text: "They appear after the first read of a connected platform.", icon: UserCog }}
        row={(r) => (
          <>
            <td><Thing id={r.id} name={r.display_name} platform={r.platform} type={r.role_type} line={[r.connection_name, r.is_builtin && "made by the platform"].filter(Boolean).join(", ")} /></td>
            <td><span className="flex flex-wrap items-center gap-1.5"><TypeTag type={r.role_type} platform={r.platform} />{r.is_admin && <Badge tone="bad"><CrownIcon aria-hidden />Administrator</Badge>}</span></td>
            <td className="text-ink-2"><span className="block max-w-64 truncate" title={r.scope ?? undefined}>{r.scope ?? "Everywhere"}</span></td><td className="num">{r.holders || <span className="text-ink-3">Nobody</span>}</td><td className="num text-ink-2">{r.rules || "–"}</td><td className="num text-ink-2">{r.open_findings || "–"}</td>
          </>)} />
    </>
  );
}
function Groups() {
  const list = useList<Group>("/groups");
  return (
    <>
      <FilterBar list={list} placeholder="Group name" />
      <ListTable<Group> list={list} id={(r) => r.id} label="Groups" head={["Group", { label: "Connection", cut: 1 }, "Members", "Roles"]} look={(r) => <Look id={r.id} name={r.display_name} />} empty={{ title: "No groups yet", text: "Directories such as Entra and Okta have them.", icon: UsersRound }}
        row={(r) => <><td><Thing id={r.id} name={r.display_name} platform={r.platform} type="group" /></td><td className="text-ink-2">{r.connection_name}</td><td className="num">{plural(r.members, "member")}</td><td className="num text-ink-2">{r.roles ? plural(r.roles, "role") : "–"}</td></>} />
    </>
  );
}
