"use client";
import { Check, KeyRound, LockOpen, MoreHorizontal, PencilLine, Plus, Smartphone, UserCheck, UserX } from "lucide-react";
import { useState } from "react";
import { api } from "@/lib/api";
import { ago } from "@/lib/format";
import { useAct, useCan, useGet, useMe, useParam } from "@/lib/hooks";
import { seal } from "@/lib/seal";
import type { User } from "@/lib/types";
import { ROLE } from "@/components/labels";
import { Avatar, Badge, Button, Confirm, Dialog, Empty, Field, IconButton, Input, Load, Menu, Page, Panel, Select, Table, Tabs } from "@/components/ui";

const MAY: [string, string, string[]][] = [["See every page", "read", ["admin", "operator", "analyst", "viewer"]], ["Download reports and tables", "export", ["admin", "operator", "analyst", "viewer"]], ["Work on findings, alerts, fixes and investigations", "write", ["admin", "analyst"]], ["Run checks and reads", "operate", ["admin", "analyst"]], ["Approve fixes of others", "approve", ["admin", "operator"]], ["Switch checks on and off, trust accounts", "policies", ["admin", "operator"]], ["See the audit log of everybody", "audit", ["admin", "operator"]], ["Connect platforms", "integrations", ["admin"]], ["See exposed secrets", "exposure", ["admin"]], ["Add people and set roles", "users", ["admin"]]];
const ROLES = ["admin", "operator", "analyst", "viewer"];
export default function Users() {
  const may = useCan()("users"), q = useGet<User[]>(may ? "/users" : null), me = useMe().data?.user, [tab, setTab] = useParam("tab", "people"), [add, setAdd] = useParam("new"), [edit, setEdit] = useState<User | null>(null), [pw, setPw] = useState<User | null>(null), [off, setOff] = useState<User | null>(null);
  const act = useAct((v: { u: User; body: Record<string, unknown>; said: string }) => api.patch(`/users/${v.u.id}`, v.body), { done: (_, v) => v.said, then: () => setOff(null) });
  return (
    <Page wide title="Users and roles" about="Who can sign in to this workspace, and what they may do." actions={may && <Button look="primary" onClick={() => setAdd("1")}><Plus />Add a person</Button>}>
      <Tabs label="People or roles" value={tab} onChange={setTab} className="mb-4" items={[{ key: "people", label: "People", count: q.data?.length }, { key: "roles", label: "What each role may do" }]} />
      {tab === "roles" ? (
        <Panel body="p-0"><Table label="What each role may do" head={["", ...ROLES.map((r) => ({ label: ROLE[r][0], className: "text-center" }))]}>{MAY.map(([what, k, who]) => <tr key={k}><td>{what}</td>{ROLES.map((r) => <td key={r} className="text-center">{who.includes(r) ? <><Check aria-hidden className="mx-auto size-4.5 text-good" /><span className="sr-only">Yes</span></> : <span className="text-ink-3"><span aria-hidden>–</span><span className="sr-only">No</span></span>}</td>)}</tr>)}</Table></Panel>
      ) : !may ? <Panel><Empty title="Only administrators see this" icon={UserCheck}>Ask one of them to add somebody or to change a role.</Empty></Panel> : (
        <Panel body="p-0"><Load q={q}>{(d) => <Table label="People" head={["Person", "Role", { label: "Signs in with", cut: 1 }, "Status", { label: "Last sign-in", cut: 2 }, { label: "", className: "w-14" }]}>{d.map((u) => (
          <tr key={u.id}><td><span className="flex items-center gap-3"><Avatar name={u.full_name || u.email} className="size-9" /><span className="min-w-0"><span className="block truncate font-medium">{u.full_name || u.email}{u.id === me?.id && <span className="font-normal text-ink-3"> (you)</span>}</span><span className="block truncate text-sm text-ink-2">{u.email}</span></span></span></td><td title={ROLE[u.role]?.[1]}>{ROLE[u.role]?.[0] ?? u.role}</td>
            <td className="text-ink-2">{u.auth_method === "local_password" ? (u.mfa_enabled ? "Password and code" : "Password only") : "Company sign-in"}</td><td>{!u.is_active ? <Badge>Switched off</Badge> : u.is_locked ? <Badge tone="bad">Locked for now</Badge> : <Badge tone="good">Active</Badge>}</td><td className="whitespace-nowrap text-ink-2">{u.last_login_at ? ago(u.last_login_at) : "Never"}</td>
            <td className="text-right"><Menu trigger={<IconButton label={`More for ${u.full_name || u.email}`}><MoreHorizontal /></IconButton>} items={[{ label: "Edit", icon: <PencilLine />, onSelect: () => setEdit(u) }, ...(u.auth_method === "local_password" && u.id !== me?.id ? [{ label: "Set a new password", icon: <KeyRound />, onSelect: () => setPw(u) }] : []), ...(u.is_locked ? [{ label: "Unlock", icon: <LockOpen />, onSelect: () => act.mutate({ u, body: { unlock: true }, said: "Unlocked" }) }] : []), ...(u.mfa_enabled && u.id !== me?.id ? [{ label: "Reset the second step", icon: <Smartphone />, onSelect: () => act.mutate({ u, body: { reset_mfa: true }, said: "The second step is off. They can set it up again." }) }] : []), ...(u.id !== me?.id ? [null, u.is_active ? { label: "Switch off", icon: <UserX />, danger: true, onSelect: () => setOff(u) } : { label: "Switch on", icon: <UserCheck />, onSelect: () => act.mutate({ u, body: { is_active: true }, said: "They can sign in again" }) }] : [])]} /></td></tr>))}</Table>}</Load></Panel>
      )}
      {add && may && <Add onClose={() => setAdd("")} />}
      {edit && <Edit u={edit} self={edit.id === me?.id} onClose={() => setEdit(null)} />}
      {pw && <NewPassword u={pw} onClose={() => setPw(null)} />}
      <Confirm open={Boolean(off)} onClose={() => setOff(null)} onYes={() => off && act.mutate({ u: off, body: { is_active: false }, said: "Switched off and signed out" })} busy={act.isPending} danger title={`Switch off ${off?.full_name || off?.email}`} yes="Switch off">They are signed out everywhere at once and cannot sign in again. What they did stays in the audit log.</Confirm>
    </Page>
  );
}
const RolePick = ({ value, onChange, disabled }: { value: string; onChange: (v: string) => void; disabled?: boolean }) => <Field label="Role" help={ROLE[value]?.[1]}><Select value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>{ROLES.map((r) => <option key={r} value={r}>{ROLE[r][0]}</option>)}</Select></Field>;
const PasswordField = ({ value, onChange, error }: { value: string; onChange: (v: string) => void; error?: string }) => <Field label="First password" help="At least 12 characters. They choose their own when they sign in." error={error}><Input type="text" autoComplete="off" spellCheck={false} required minLength={12} value={value} onChange={(e) => onChange(e.target.value)} /></Field>;
function Add({ onClose }: { onClose: () => void }) {
  const sso = useMe().data?.workspace.sso, [email, setEmail] = useState(""), [name, setName] = useState(""), [role, setRole] = useState("viewer"), [how, setHow] = useState("local_password"), [pw, setPw] = useState("");
  const save = useAct(async () => api.post("/users", { email, full_name: name, role, auth_method: how, ...(how === "local_password" ? { password: await seal(pw) } : {}) }), { done: "Added. Tell them how to sign in, nothing is sent from here.", then: onClose });
  return <Dialog open onClose={onClose} title="Add a person" about="No email is sent. Give them the address of this page and their first password yourself."><form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}><Field label="Name"><Input required maxLength={200} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" /></Field><Field label="Work email"><Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" /></Field><RolePick value={role} onChange={setRole} />{sso && <Field label="Signs in with"><Select value={how} onChange={(e) => setHow(e.target.value)}><option value="sso_oidc">Company sign-in</option><option value="local_password">Password</option></Select></Field>}{how === "local_password" && <PasswordField value={pw} onChange={setPw} />}<div className="flex justify-end gap-2"><Button onClick={onClose}>Cancel</Button><Button type="submit" look="primary" busy={save.isPending}>Add</Button></div></form></Dialog>;
}
function Edit({ u, self, onClose }: { u: User; self: boolean; onClose: () => void }) {
  const [name, setName] = useState(u.full_name), [role, setRole] = useState<string>(u.role), save = useAct(() => api.patch(`/users/${u.id}`, { full_name: name, ...(role !== u.role ? { role } : {}) }), { done: role !== u.role ? "Saved. They sign in again with the new role." : "Saved", then: onClose });
  return <Dialog open onClose={onClose} title={`Edit ${u.full_name || u.email}`}><form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}><Field label="Name"><Input required maxLength={200} value={name} onChange={(e) => setName(e.target.value)} /></Field><RolePick value={role} onChange={setRole} disabled={self} />{self && <p className="text-sm text-ink-2">Another administrator has to change your own role.</p>}<div className="flex justify-end gap-2"><Button onClick={onClose}>Cancel</Button><Button type="submit" look="primary" busy={save.isPending}>Save</Button></div></form></Dialog>;
}
function NewPassword({ u, onClose }: { u: User; onClose: () => void }) {
  const [pw, setPw] = useState(""), save = useAct(async () => api.patch(`/users/${u.id}`, { password: await seal(pw) }), { done: "Set. They were signed out and choose their own at the next sign-in.", then: onClose });
  return <Dialog open onClose={onClose} title={`New password for ${u.full_name || u.email}`}><form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}><PasswordField value={pw} onChange={setPw} /><div className="flex justify-end gap-2"><Button onClick={onClose}>Cancel</Button><Button type="submit" look="primary" busy={save.isPending} disabled={pw.length < 12}>Set password</Button></div></form></Dialog>;
}
