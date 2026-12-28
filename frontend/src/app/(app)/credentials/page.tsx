"use client";
import { CalendarXIcon, HourglassIcon, KeyIcon, MoonIcon } from "@phosphor-icons/react";
import { Download, KeyRound, Users } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { ago, days, human, int } from "@/lib/format";
import { useCan, useFilters, useNames } from "@/lib/hooks";
import type { Credential } from "@/lib/types";
import { FilterBar, ListTable, Look, OwnerDialog, PickBar, useList, usePicked, type Sort } from "@/components/lists";
import { BAND, BANDS, Score, Thing, TypeTag } from "@/components/labels";
import { Expiry, STORE } from "@/components/record";
import { StatRow } from "@/components/stats";
import { useTrends } from "@/components/trends";
import { Badge, Button, LinkButton, Page } from "@/components/ui";

const SORTS: Sort[] = [["", "Lowest score", { sort_by: "score", sort_order: "asc" }], ["expires", "Expires first", { sort_by: "expires_at", sort_order: "asc" }], ["old", "Oldest", { sort_by: "created_at_source", sort_order: "asc" }], ["used", "Last used", { sort_by: "last_used_at" }], ["name", "Name", { sort_by: "display_name", sort_order: "asc" }]];
type Counts = { total: number; expiring: number; expired: number; exposed: number; plaintext: number; long_lived: number; unused: number; old: number };

export default function Credentials() {
  const move = useTrends(), n = useNames(), f = useFilters().data, can = useCan(), [owner, setOwner] = useState(false);
  const list = useList<Credential, Counts>("/credentials", { tally: (c) => ({ expired: { 1: c.expired }, exposed: { 1: c.exposed }, plain: { 1: c.plaintext } }), sorts: SORTS, fields: [
    { many: true, key: "type", param: "credential_type", label: "Type", options: (f?.credential_types ?? []).map((t) => [t.type, n.type(t.type)]) },
    { many: true, key: "store", param: "secret_store", label: "Kept in", options: (f?.secret_stores ?? []).map((t) => [t.type, STORE[t.type] ?? human(t.type)]) },
    { many: true, key: "band", label: "Score", options: BANDS.map((b) => [b, `${BAND[b][0]}, ${BAND[b][1].toLowerCase()}`]) },
    { key: "expires", param: "expires_within_days", label: "Expires within", options: [["7", "7 days"], ["30", "30 days"], ["90", "90 days"]] },
    { key: "older", param: "older_than_days", label: "Older than", options: [["90", "90 days"], ["180", "180 days"], ["365", "A year"]] },
    { key: "unused", param: "unused_days", label: "Not used for", options: [["30", "30 days"], ["90", "90 days"], ["365", "A year"]] },
    { key: "expired", label: "Expired", options: [["1", "Yes"], ["0", "No"]], send: (v) => ({ expired: v === "1" }) },
    { key: "exposed", label: "Exposed in code", options: [["1", "Yes"], ["0", "No"]], send: (v) => ({ is_exposed: v === "1" }) },
    { key: "plain", label: "In plain text", options: [["1", "Yes"], ["0", "No"]], send: (v) => ({ is_plaintext: v === "1" }) },
    { many: true, key: "state", param: "status", label: "Status", options: (f?.credential_statuses ?? []).map((t) => [t.type, human(t.type)]) },
    { key: "unowned", label: "Has an owner", options: [["0", "Yes"], ["1", "No"]], send: (v) => ({ has_owner: v === "0" }) },
  ] });
  const c = list.counts, [picked, setPicked] = usePicked(list.key);
  return (
    <Page wide title="Credentials" about="Keys, tokens, secrets, passwords and certificates. Only what they are called is read, never the secret itself." actions={can("export") && <LinkButton href="/reports?new=credentials"><Download />Report</LinkButton>}>
      <StatRow label="Credentials in numbers" items={[
        { key: "a", label: "Credentials", value: c?.total ?? "–", icon: KeyIcon, note: c ? `${int(c.long_lived)} never expire or live long` : "", ...move("credentials") }, { key: "e", label: "Expire soon", value: c?.expiring ?? "–", icon: HourglassIcon, note: "Within 30 days", href: "/credentials?expires=30", ...move("expiring", "down", "var(--series-2)") },
        { key: "o", label: "Old", value: c?.old ?? "–", icon: CalendarXIcon, note: "Not rotated for 90 days", href: "/credentials?older=90" }, { key: "u", label: "Not used", value: c?.unused ?? "–", icon: MoonIcon, note: "For 90 days", href: "/credentials?unused=90" }]} />
      <FilterBar list={list} placeholder="Name, id or holder" />
      <ListTable<Credential> list={list} id={(r) => r.id} name={(r) => r.display_name || r.name} label="Credentials" picked={can("write") ? picked : undefined} onPick={setPicked} head={["Credential", { label: "Type", cut: 3 }, "Score", "Belongs to", { label: "Age", cut: 2 }, "Expires", { label: "Last used", cut: 1 }]}
        look={(r) => <Look id={r.id} name={r.display_name || r.name} />} empty={{ title: "No credentials yet", text: "They appear after the first read of a connected platform.", icon: KeyRound }}
        row={(r) => (
          <>
            <td><Thing id={r.id} name={r.display_name || r.name} platform={r.platform} type={r.credential_type} line={r.connection_name} /></td>
            <td><span className="flex flex-wrap items-center gap-1.5"><TypeTag type={r.credential_type} platform={r.platform} />{r.is_exposed && <Badge tone="bad">Exposed</Badge>}{r.is_plaintext && <Badge tone="bad">Plain text</Badge>}{r.status !== "active" && r.status !== "expired" && <Badge>{human(r.status)}</Badge>}</span></td>
            <td><Score value={r.score} /></td><td>{r.principal ? <Link href={`/records/${r.principal.id}`} className="block max-w-48 truncate hover:underline" title={r.principal.display_name}>{r.principal.display_name}</Link> : <span className="text-ink-3">Nobody</span>}</td>
            <td className="whitespace-nowrap text-ink-2">{days(r.age_days)}</td><td className="whitespace-nowrap"><Expiry c={r} /></td><td className="whitespace-nowrap text-ink-2">{r.last_used_at ? ago(r.last_used_at) : "Never seen"}</td>
          </>)} />
      <PickBar n={picked.length} clear={() => setPicked([])} label="With the chosen credentials"><Button size="sm" look="primary" onClick={() => setOwner(true)}><Users />Set the owner</Button></PickBar>
      <OwnerDialog ids={picked} open={owner} onClose={() => setOwner(false)} />
    </Page>
  );
}
