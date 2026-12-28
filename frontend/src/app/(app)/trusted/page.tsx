"use client";
import { HandshakeIcon, QuestionIcon } from "@phosphor-icons/react";
import { MoreHorizontal, PencilLine, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { ago, int, plural } from "@/lib/format";
import { useAct, useCan, useNames } from "@/lib/hooks";
import type { Known, PageOf, Unknown } from "@/lib/types";
import { PlatformTile, VendorTile } from "@/components/brand";
import { FilterBar, ListTable, useList } from "@/components/lists";
import { StatRow } from "@/components/stats";
import { Button, Confirm, Dialog, Field, IconButton, Input, Load, Menu, Page, Panel, Select, Table, Tag, Textarea } from "@/components/ui";

const KIND: Record<string, [string, string, number]> = { own: ["Ours", "Another account of this company", 165], vendor: ["Vendor", "A service we pay for", 262], partner: ["Partner", "A company we work with", 62], external: ["Other", "Known, but not covered by a contract", 25] };
type Draft = { platform: string; scope_id: string; scope_type: string; scope_name: string; notes: string; old?: boolean };
export default function Trusted() {
  const n = useNames(), list = useList<Known, { known: number }>("/trusted", { fields: [{ many: true, key: "kind", param: "scope_type", label: "Kind", options: Object.entries(KIND).map(([k, [l]]) => [k, l]) }, { many: true, key: "platform", label: "Platform", options: (n.meta?.platforms ?? []).map((p) => [p.key, p.name]) }] }), q = list.q as { data?: PageOf<Known> & { unknown: Unknown[] }; error: Error | null; refetch: () => unknown }, can = useCan()("policies"), [edit, setEdit] = useState<Draft | null>(null), [drop, setDrop] = useState<Known | null>(null), del = useAct((k: Known) => api.del(`/trusted/${k.platform}/${encodeURIComponent(k.scope_id)}`), { done: "Removed", then: () => setDrop(null) });
  return (
    <Page wide title="Trusted accounts" about="Accounts of other companies that may use your identities. Every one that is not on this list becomes a finding." actions={can && <Button look="primary" onClick={() => setEdit({ platform: "aws", scope_id: "", scope_type: "vendor", scope_name: "", notes: "" })}><Plus />Add an account</Button>}>
      <Load q={q}>{(d) => (
        <div className="space-y-5">
          <StatRow className="mb-5" label="Accounts in numbers" items={[{ key: "u", label: "Unknown", value: int(d.unknown[0]?.of ?? 0), icon: QuestionIcon, note: d.unknown.length ? "Find out who they are" : "Nobody unknown has access" }, { key: "k", label: "Known", value: int(d.pagination.total_count), icon: HandshakeIcon, note: "On the list below" }]} />
          {d.unknown.length > 0 && !list.filtered && d.pagination.page === 1 && <Panel title="Nobody knows these yet" about="They can use an identity of yours. Find out who they are, then add them or take the access away." body="p-0"><Table label="Unknown accounts" head={["Account", "Who they can use", "Last used", { label: "", className: "w-32" }]}>{d.unknown.map((u) => <tr key={u.platform + u.scope_id}><td><span className="flex items-center gap-3"><PlatformTile name={u.platform} tip /><span className="min-w-0"><span className="num block font-medium">{u.scope_id}</span><span className="block text-sm text-ink-2">{n.of(u.platform)?.scope_label ?? "Account"} on {n.short(u.platform)}</span></span></span></td><td><span className="block">{u.identities.slice(0, 3).map((i, x) => <span key={i.id}>{x > 0 && ", "}<Link href={`/records/${i.id}?tab=access`} className="hover:underline">{i.name}</Link></span>)}{u.used_by > 3 && ` and ${int(u.used_by - 3)} more`}</span></td><td className="whitespace-nowrap text-ink-2">{u.last_used_at ? ago(u.last_used_at) : "Never seen"}</td><td className="text-right">{can && <Button size="sm" onClick={() => setEdit({ platform: u.platform, scope_id: u.scope_id, scope_type: "vendor", scope_name: "", notes: "" })}><ShieldCheck />I know it</Button>}</td></tr>)}</Table></Panel>}
          <section aria-label="Known accounts"><h2 className="mb-3 text-md">Known</h2><FilterBar list={list} placeholder="Name or account" />
            <ListTable<Known> list={list} id={(k) => k.platform + k.scope_id} label="Known accounts" head={["Name", "Account", "Kind", { label: "Used by", cut: 2 }, { label: "Changed", cut: 1 }, { label: "", className: "w-14" }]} empty={{ title: "No accounts yet", text: "Add vendors and partners, so that only strangers are reported.", icon: ShieldCheck }}
              row={(k) => <><td><span className="flex items-center gap-3"><VendorTile name={k.scope_name} platform={k.platform} /><span className="min-w-0"><span className="block truncate font-medium">{k.scope_name}</span><span className="block max-w-72 truncate text-sm text-ink-2">{k.notes || n.short(k.platform)}</span></span></span></td><td className="num text-ink-2">{k.scope_id}</td><td><Tag hue={KIND[k.scope_type]?.[2]}>{KIND[k.scope_type]?.[0] ?? k.scope_type}</Tag></td><td className="text-ink-2">{k.used_by ? plural(k.used_by, "identity", "identities") : "Nothing"}</td><td className="whitespace-nowrap text-ink-2">{ago(k.updated_at)}</td><td className="text-right">{can && <Menu trigger={<IconButton label={`More for ${k.scope_name}`}><MoreHorizontal /></IconButton>} items={[{ label: "Edit", icon: <PencilLine />, onSelect: () => setEdit({ ...k, notes: k.notes ?? "", old: true }) }, { label: "Remove", icon: <Trash2 />, danger: true, onSelect: () => setDrop(k) }]} />}</td></>} /></section>
        </div>)}</Load>
      {edit && <Edit d={edit} onClose={() => setEdit(null)} />}
      <Confirm open={Boolean(drop)} onClose={() => setDrop(null)} onYes={() => drop && del.mutate(drop)} busy={del.isPending} danger title={`Remove ${drop?.scope_name ?? ""}`} yes="Remove">Everything it can use becomes a finding again. Its access itself does not change.</Confirm>
    </Page>
  );
}
function Edit({ d, onClose }: { d: Draft; onClose: () => void }) {
  const n = useNames(), [v, setV] = useState(d), put = (k: keyof Draft) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value }), p = n.of(v.platform);
  const save = useAct(() => api.put("/trusted", { platform: v.platform, scope_id: v.scope_id, scope_type: v.scope_type, scope_name: v.scope_name, notes: v.notes }), { done: "Saved. The next assessment takes it into account.", then: onClose });
  return (
    <Dialog open onClose={onClose} title={d.old ? `Edit ${d.scope_name}` : "Add a trusted account"}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <div className="grid gap-4 sm:grid-cols-2"><Field label="Platform"><Select value={v.platform} disabled={d.old} onChange={put("platform")}>{n.meta?.platforms.map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}</Select></Field><Field label={p?.scope_label ?? "Account"}><Input required disabled={d.old} value={v.scope_id} onChange={put("scope_id")} placeholder={p?.scope_hint} /></Field></div>
        <Field label="Whose is it"><Input required maxLength={255} value={v.scope_name} onChange={put("scope_name")} placeholder="Datadog" /></Field>
        <Field label="Kind" help={KIND[v.scope_type]?.[1]}><Select value={v.scope_type} onChange={put("scope_type")}>{Object.entries(KIND).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="Note" optional help="Where the contract is, or who asked for it."><Textarea rows={2} maxLength={2000} value={v.notes} onChange={put("notes")} /></Field>
        <div className="flex justify-end gap-2"><Button onClick={onClose}>Cancel</Button><Button type="submit" look="primary" busy={save.isPending}>Save</Button></div>
      </form>
    </Dialog>
  );
}
