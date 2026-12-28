"use client";
import { Monitor, Moon, Sun } from "lucide-react";
import { useState } from "react";
import { api } from "@/lib/api";
import { ago, date } from "@/lib/format";
import { useAct, useGet, useMe } from "@/lib/hooks";
import type { Session } from "@/lib/types";
import { PasswordForm, SecondStep } from "@/components/account";
import { useTheme } from "@/components/shell";
import { ROLE } from "@/components/labels";
import { Avatar, Badge, Button, Dialog, Load, Page, Panel, Rows, Segmented, Tile } from "@/components/ui";
import { DesktopIcon, DeviceMobileIcon } from "@phosphor-icons/react";

const browser = (u?: string | null) => { if (!u) return "A program"; const b = /Edg\//.test(u) ? "Edge" : /Firefox\//.test(u) ? "Firefox" : /Chrome\//.test(u) ? "Chrome" : /Safari\//.test(u) ? "Safari" : u.split(/[/ ]/)[0], o = /iPhone|iPad/.test(u) ? "iPhone or iPad" : /Android/.test(u) ? "Android" : /Windows/.test(u) ? "Windows" : /Mac OS/.test(u) ? "Mac" : /Linux/.test(u) ? "Linux" : ""; return o ? `${b} on ${o}` : b; };
export default function Account() {
  const me = useMe(), sessions = useGet<Session[]>("/me/sessions"), end = useAct((id: string) => api.del(`/me/sessions/${id}`), { done: (_, id) => (id === "others" ? "All other browsers were signed out" : "Signed out") }), [change, setChange] = useState(false), [more, setMore] = useState(false), [theme, setTheme] = useTheme();
  return (
    <Page title="Your account">
      <Load q={me}>{({ user: u, workspace: w }) => (
        <div className="space-y-5">
          <Panel><div className="flex flex-wrap items-center gap-4"><Avatar name={u.full_name || u.email} className="size-14 text-lg" /><div className="min-w-0"><p className="text-lg">{u.full_name}</p><p className="text-ink-2">{u.email}</p></div></div><Rows className="mt-6 gap-y-4 sm:grid-cols-[10rem_1fr]" items={[["Workspace", w.name], ["Role", <span key="r">{ROLE[u.role]?.[0]}. <span className="text-ink-2">{ROLE[u.role]?.[1]}</span></span>], ["Here since", date(u.created_at)]]} /></Panel>
          <Panel title="Look"><Segmented label="Look" value={theme} onChange={setTheme} items={[{ key: "light", label: <span className="flex items-center gap-1.5"><Sun className="size-4" />Light</span> }, { key: "dark", label: <span className="flex items-center gap-1.5"><Moon className="size-4" />Dark</span> }, { key: "system", label: <span className="flex items-center gap-1.5"><Monitor className="size-4" />Like the device</span> }]} /></Panel>
          {u.auth_method === "local_password" ? <><Panel title="Password" actions={<Button onClick={() => setChange(true)}>Change password</Button>}><p className="text-ink-2">{u.password_changed_at ? `Last changed ${ago(u.password_changed_at)}.` : "Not changed since the account was made."}</p></Panel><Panel title="Second step at sign-in"><SecondStep /></Panel></> : <Panel title="Signing in"><p className="text-ink-2">You sign in with your company account. Its password and second step are managed there.</p></Panel>}
          <Panel title="Where you are signed in" actions={(sessions.data?.length ?? 0) > 1 && <Button busy={end.isPending && end.variables === "others"} onClick={() => end.mutate("others")}>Sign out everywhere else</Button>}><Load q={sessions}>{(d) => <><ul className="divide-y">{[...d].sort((a, b) => Number(b.is_current) - Number(a.is_current)).slice(0, more ? 100 : 5).map((s) => <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0"><Tile icon={/iPhone|Android/.test(s.user_agent ?? "") ? DeviceMobileIcon : DesktopIcon} /><div className="min-w-0 flex-1"><p className="font-medium">{browser(s.user_agent)}</p><p className="text-sm text-ink-2">{s.ip}, last used {ago(s.last_seen_at)}</p></div>{s.is_current ? <Badge tone="good">This browser</Badge> : <Button size="sm" onClick={() => end.mutate(s.id)}>Sign out</Button>}</li>)}</ul>{d.length > 5 && !more && <Button size="sm" look="quiet" className="mt-3" onClick={() => setMore(true)}>Show all {d.length}</Button>}</>}</Load></Panel>
        </div>)}</Load>
      <Dialog open={change} onClose={() => setChange(false)} title="Change your password"><PasswordForm onDone={() => setChange(false)} /></Dialog>
    </Page>
  );
}
