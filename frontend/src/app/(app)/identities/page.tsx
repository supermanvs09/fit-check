"use client";
import { CrownIcon, FingerprintIcon, MoonIcon, UserMinusIcon } from "@phosphor-icons/react";
import { Download, Fingerprint, Plug, Users } from "lucide-react";
import { useState } from "react";
import { ago, int, plural } from "@/lib/format";
import { useCan, useFilters, useNames } from "@/lib/hooks";
import type { Identity } from "@/lib/types";
import { FilterBar, ListTable, Look, OwnerDialog, PickBar, useList, usePicked, type Sort } from "@/components/lists";
import { BAND, BANDS, Owner, Score, Thing, TypeTag } from "@/components/labels";
import { StatRow } from "@/components/stats";
import { useTrends } from "@/components/trends";
import { Badge, Button, LinkButton, Page } from "@/components/ui";

const SORTS: Sort[] = [["", "Last used", { sort_by: "last_active_at" }], ["score", "Lowest score", { sort_by: "score", sort_order: "asc" }], ["name", "Name", { sort_by: "display_name", sort_order: "asc" }], ["new", "Newest here", { sort_by: "first_seen" }], ["quiet", "Longest unused", { sort_by: "last_active_at", sort_order: "asc" }]];
type Counts = { total: number; privileged: number; unowned: number; idle: number; disabled: number; new_last_30d: number };

export default function Identities() {
  const move = useTrends(), n = useNames(), f = useFilters().data, can = useCan(), [owner, setOwner] = useState(false);
  const list = useList<Identity, Counts>("/identities", { fixed: { identity_class: "non_human" }, sorts: SORTS, fields: [
    { many: true, key: "type", param: "principal_type", label: "Type", options: (f?.machine_types ?? []).map((t) => [t.type, n.type(t.type)]) },
    { key: "privileged", param: "is_privileged", label: "Rights", options: [["1", "Administrators"], ["0", "Everybody else"]], send: (v) => ({ is_privileged: v === "1" }) },
    { many: true, key: "team", param: "owner_team", label: "Owner", options: (f?.owner_teams ?? []).map((t) => [t.type, t.type]) },
    { many: true, key: "band", label: "Score", options: BANDS.map((b) => [b, `${BAND[b][0]}, ${BAND[b][1].toLowerCase()}`]) },
    { key: "idle", param: "idle_days", label: "Not used for", options: [["30", "30 days"], ["90", "90 days"], ["180", "180 days"], ["365", "A year"]] },
    { many: true, key: "env", param: "environment", label: "Environment", options: (f?.environments ?? []).map((t) => [t.type, t.type.replace(/^./, (c) => c.toUpperCase())]) },
    { key: "unowned", label: "Has an owner", options: [["0", "Yes"], ["1", "No"]], send: (v) => ({ has_owner: v === "0" }) },
    { key: "tofix", label: "Something to fix", options: [["1", "Yes"], ["0", "No"]], send: (v) => ({ has_findings: v === "1" }) },
    { key: "state", param: "status", label: "Status", options: [["active", "Active"], ["disabled", "Switched off"]] },
    { key: "new", param: "new_days", label: "First seen within", options: [["7", "7 days"], ["30", "30 days"], ["90", "90 days"]] },
    { many: true, key: "region", label: "Region", options: (f?.regions ?? []).map((t) => [t.type, t.type]) },
  ] });
  const c = list.counts, [picked, setPicked] = usePicked(list.key);
  return (
    <Page wide title="Identities" about="Everything that signs in without being a person: roles, service accounts, applications, workloads and machines."
      actions={<>{can("export") && <LinkButton href="/reports?new=identities"><Download />Report</LinkButton>}{can("integrations") && <LinkButton look="primary" href="/integrations?add=1"><Plug />Connect a platform</LinkButton>}</>}>
      <StatRow label="Identities in numbers" items={[
        { key: "a", label: "Identities", value: c?.total ?? "–", icon: FingerprintIcon, note: c ? `${int(c.new_last_30d)} new in 30 days` : "", ...move("identities") }, { key: "p", label: "Administrators", value: c?.privileged ?? "–", icon: CrownIcon, note: "Can do everything", href: "/identities?privileged=1", ...move("privileged", "down", "var(--series-2)") },
        { key: "o", label: "No owner", value: c?.unowned ?? "–", icon: UserMinusIcon, note: "Nobody to ask", href: "/identities?unowned=1", ...move("unowned", "down", "var(--good)") }, { key: "i", label: "Not used", value: c?.idle ?? "–", icon: MoonIcon, note: "For 90 days", href: "/identities?idle=90", ...move("idle", "down", "var(--ink-3)") }]} />
      <FilterBar list={list} placeholder="Name, id or team" />
      <ListTable<Identity> list={list} id={(r) => r.id} name={(r) => r.display_name} label="Identities" picked={can("write") ? picked : undefined} onPick={setPicked} head={["Identity", { label: "Type", cut: 3 }, "Score", "To fix", { label: "Owner", cut: 2 }, { label: "Credentials", cut: 1 }, "Last used"]}
        look={(r) => <Look id={r.id} name={r.display_name} />} empty={{ title: "No identities yet", text: "They appear after the first read of a connected platform.", icon: Fingerprint }}
        row={(r) => (
          <>
            <td><Thing id={r.id} name={r.display_name} platform={r.platform} type={r.principal_type} line={[r.connection_name, r.region].filter(Boolean).join(", ")} /></td>
            <td><span className="flex flex-wrap items-center gap-1.5"><TypeTag type={r.principal_type} platform={r.platform} />{r.is_privileged && <Badge tone="bad"><CrownIcon aria-hidden />Administrator</Badge>}{!r.is_enabled && <Badge>Switched off</Badge>}</span></td>
            <td><Score value={r.score} /></td><td className="num text-ink-2">{r.checks_failed || "–"}</td><td><Owner team={r.owner_team} contact={r.owner_contact} /></td><td className="num text-ink-2">{r.credential_count || "–"}</td>
            <td className="whitespace-nowrap text-ink-2">{r.last_active_at ? ago(r.last_active_at) : "Never seen"}</td>
          </>)} />
      <PickBar n={picked.length} clear={() => setPicked([])} label="With the chosen identities"><Button size="sm" look="primary" onClick={() => setOwner(true)}><Users />Set the owner</Button></PickBar>
      <OwnerDialog ids={picked} open={owner} onClose={() => { setOwner(false); }} />
      <p className="sr-only" aria-live="polite">{plural(picked.length, "identity", "identities")} selected</p>
    </Page>
  );
}
