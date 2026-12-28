"use client";
import { CalendarBlankIcon, ClockIcon, CrownIcon, DesktopIcon, DeviceMobileIcon, HourglassIcon, KeyIcon, PulseIcon, UsersIcon } from "@phosphor-icons/react";
import { KeyRound, LockOpen, MoreHorizontal, PencilLine, Plus, Smartphone, UserCheck, UserX } from "lucide-react";
import { useState } from "react";
import { api } from "@/lib/api";
import { ago, date, int, plural } from "@/lib/format";
import { useAct, useCan, useGet, useMe, useParam } from "@/lib/hooks";
import { seal } from "@/lib/seal";
import type { Entry, PageOf, User } from "@/lib/types";
import { did as say, Sign } from "@/components/did";
import { ROLE } from "@/components/labels";
import { FilterBar, ListTable, useList } from "@/components/lists";
import { StatRow } from "@/components/stats";
import { Avatar, Badge, Button, Confirm, Dialog, Empty, Field, IconButton, Input, LinkButton, Load, Menu, Page, Panel, Rows, Select, Tag } from "@/components/ui";

type Counts = { total: number; active: number; admins: number; second_step: number; quiet: number };
const ROLES = ["admin", "operator", "analyst", "viewer"];
export default function Users() {
  const inside = useMe().data?.workspace.example, may = useCan()("users") && !inside, list = useList<User, Counts>(may ? "/users" : null, { fields: [{ many: true, key: "role", label: "Role", options: ROLES.map((r) => [r, ROLE[r][0]]) }, { key: "state", label: "Status", options: [["active", "Active"], ["off", "Switched off"], ["locked", "Locked"]] }] }), c = list.counts, me = useMe().data?.user, [add, setAdd] = useParam("new"), [edit, setEdit] = useState<User | null>(null), [pw, setPw] = useState<User | null>(null), [off, setOff] = useState<User | null>(null), [see, setSee] = useState(""), seen = list.rows.find((u) => u.id === see);
  const act = useAct((v: { u: User; body: Record<string, unknown>; said: string }) => api.patch(`/users/${v.u.id}`, v.body), { done: (_, v) => v.said, then: () => setOff(null) });
  const todo = (u: User) => [{ label: "Edit", icon: <PencilLine />, onSelect: () => setEdit(u) }, ...(u.auth_method === "local_password" && u.id !== me?.id ? [{ label: "Set a new password", icon: <KeyRound />, onSelect: () => setPw(u) }] : []), ...(u.is_locked ? [{ label: "Unlock", icon: <LockOpen />, onSelect: () => act.mutate({ u, body: { unlock: true }, said: "Unlocked" }) }] : []), ...(u.mfa_enabled && u.id !== me?.id ? [{ label: "Reset the second step", icon: <Smartphone />, onSelect: () => act.mutate({ u, body: { reset_mfa: true }, said: "The second step is off. They can set it up again." }) }] : []), ...(u.id !== me?.id ? [null, u.is_active ? { label: "Switch off", icon: <UserX />, danger: true, onSelect: () => setOff(u) } : { label: "Switch on", icon: <UserCheck />, onSelect: () => act.mutate({ u, body: { is_active: true }, said: "They can sign in again" }) }] : [])];
  return (
    <Page wide title="Users" about="Who can sign in to this workspace, and what they may do." actions={may && <Button look="primary" onClick={() => setAdd("1")}><Plus />Add a person</Button>}>
      {may && <StatRow label="People in numbers" items={[{ key: "p", label: "Can sign in", value: c ? int(c.active) : "–", icon: UsersIcon, note: c && c.total > c.active ? `${int(c.total - c.active)} switched off` : "Nobody is switched off" }, { key: "a", label: "Administrators", value: c ? int(c.admins) : "–", icon: CrownIcon, note: "Two are safer than one" }, { key: "m", label: "With a second step", value: c ? <>{int(c.second_step)}<span className="text-lg text-ink-3"> of {int(c.active)}</span></> : "–", icon: DeviceMobileIcon, note: "Company sign-in counts" }, { key: "q", label: "Quiet for 30 days", value: c ? int(c.quiet) : "–", icon: HourglassIcon, note: "Or never signed in" }]} />}
      {!may ? <Panel><Empty title={inside ? "The example has nobody else" : "Only administrators see this"} icon={UserCheck}>{inside ? "People are added in your own workspace. Leave the example at the top of the page first." : "Ask one of them to add somebody or to change a role."}</Empty></Panel> : (
        <>
          <FilterBar list={list} placeholder="Name or email" />
          <ListTable<User> list={list} id={(u) => u.id} label="People" head={["Person", "Role", { label: "Signs in with", cut: 1 }, "Status", { label: "Last sign-in", cut: 2 }, { label: "", className: "w-14" }]} empty={{ title: "Nobody yet", text: "Add the first person." }}
            row={(u) => <><td><span className="flex items-center gap-3"><Avatar name={u.full_name || u.email} className="size-9" /><span className="min-w-0"><button type="button" onClick={() => setSee(u.id)} className="block max-w-full truncate text-left font-medium hover:underline">{u.full_name || u.email}{u.id === me?.id && <span className="font-normal text-ink-3"> (you)</span>}</button><span className="block truncate text-sm text-ink-2">{u.email}</span></span></span></td><td title={ROLE[u.role]?.[1]}><Tag hue={HUE[u.role as string] ?? 232}>{ROLE[u.role]?.[0] ?? u.role}</Tag></td>
            <td className="text-ink-2">{u.auth_method === "local_password" ? (u.mfa_enabled ? "Password and code" : "Password only") : "Company sign-in"}</td><td>{!u.is_active ? <Badge>Switched off</Badge> : u.is_locked ? <Badge tone="bad">Locked for now</Badge> : <Badge tone="good">Active</Badge>}</td><td className="whitespace-nowrap text-ink-2">{u.last_login_at ? ago(u.last_login_at) : "Never"}</td>
            <td className="text-right"><Menu trigger={<IconButton label={`More for ${u.full_name || u.email}`}><MoreHorizontal /></IconButton>} items={todo(u)} /></td></>} />
        </>
      )}
      {seen && !edit && !pw && !off && <Person u={seen} self={seen.id === me?.id} todo={todo(seen)} onClose={() => setSee("")} />}
      {add && may && <Add onClose={() => setAdd("")} />}
      {edit && <Edit u={edit} self={edit.id === me?.id} onClose={() => setEdit(null)} />}
      {pw && <NewPassword u={pw} onClose={() => setPw(null)} />}
      <Confirm open={Boolean(off)} onClose={() => setOff(null)} onYes={() => off && act.mutate({ u: off, body: { is_active: false }, said: "Switched off and signed out" })} busy={act.isPending} danger title={`Switch off ${off?.full_name || off?.email}`} yes="Switch off">They are signed out everywhere at once and cannot sign in again. What they did stays in the audit log.</Confirm>
    </Page>
  );
}
/** Everything about one person who can sign in: who they are, how they get in, and what can be done about it. */
function Person({ u, self, todo, onClose }: { u: User; self: boolean; todo: React.ComponentProps<typeof Menu>["items"]; onClose: () => void }) {
  const did = useGet<PageOf<Entry>>("/audit", { actor: u.email, page_size: 5 }), head = "mb-3.5 mt-8 text-md";
  return (
    <Dialog open side onClose={onClose} face={<Avatar name={u.full_name || u.email} className="size-12 text-md" />} title={<>{u.full_name || u.email}{self && <span className="text-ink-3"> (you)</span>}</>} about={u.email} tools={<Menu trigger={<IconButton label="What can be done"><MoreHorizontal /></IconButton>} items={todo} />}>
      <h3 className="mb-3.5 text-md">Access</h3>
      <Rows className="gap-y-4 sm:grid-cols-[10rem_1fr]" items={[["Role", <span key="r"><Tag hue={HUE[u.role as string] ?? 232}>{ROLE[u.role]?.[0] ?? u.role}</Tag><span className="mt-1 block text-ink-2">{ROLE[u.role]?.[1]}</span></span>, UsersIcon], ["Status", !u.is_active ? <Badge key="s">Switched off</Badge> : u.is_locked ? <Badge key="s" tone="bad">Locked for now</Badge> : <Badge key="s" tone="good">Active</Badge>, PulseIcon], ["Added", `${date(u.created_at)}${u.created_by ? `, by ${u.created_by}` : ""}`, CalendarBlankIcon]]} />
      <h3 className={head}>Signing in</h3>
      <Rows className="gap-y-4 sm:grid-cols-[10rem_1fr]" items={[["With", u.auth_method === "local_password" ? "Password" : "Company sign-in", KeyIcon], ["Second step", u.auth_method !== "local_password" ? "At the company" : u.mfa_enabled ? <Badge key="m" tone="good">On</Badge> : <Badge key="m" tone="wait">Not set up</Badge>, DeviceMobileIcon], ["Last sign-in", u.last_login_at ? `${ago(u.last_login_at)}${u.last_login_ip ? `, from ${u.last_login_ip}` : ""}` : "Never", ClockIcon], ["Open now", u.sessions ? `In ${plural(u.sessions, "browser")}` : "Nowhere", DesktopIcon]]} />
      <h3 className={head}>Done last</h3>
      <Load q={did}>{(d) => !d.data.length ? <p className="text-ink-2">Nothing yet.</p> : <><ul className="space-y-3.5">{d.data.map((e) => <li key={e.id} className="flex items-center gap-3"><Sign action={e.action} className="size-8" /><span className="min-w-0 flex-1"><span className="block truncate font-medium">{say(e.action)}</span>{e.target_name && <span className="block truncate text-sm text-ink-2">{e.target_name}</span>}</span><span className="shrink-0 text-sm text-ink-3">{ago(e.at)}</span></li>)}</ul><LinkButton size="sm" className="mt-4" href={`/audit?actor=${encodeURIComponent(u.email)}`}>All in the audit log</LinkButton></>}</Load>
    </Dialog>
  );
}
const HUE: Record<string, number> = { admin: 300, operator: 262, analyst: 185 };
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
