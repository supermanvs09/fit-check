"use client";
import { Monitor, Moon, Sun } from "lucide-react";
import { useState } from "react";
import { api } from "@/lib/api";
import { ago, date } from "@/lib/format";
import { useAct, useGet, useMe } from "@/lib/hooks";
import type { Session } from "@/lib/types";
import { PasswordForm, SecondStep } from "@/components/account";
import { Line, Lines, Section } from "@/components/setting";
import { useTheme } from "@/components/theme";
import { ROLE } from "@/components/labels";
import { Avatar, Badge, Button, Dialog, Load, Page, Rows, Segmented, Tag, Tile } from "@/components/ui";
import { DesktopIcon, DeviceMobileIcon } from "@phosphor-icons/react";

const browser = (u?: string | null) => { if (!u) return "A program"; const b = /Edg\//.test(u) ? "Edge" : /Firefox\//.test(u) ? "Firefox" : /Chrome\//.test(u) ? "Chrome" : /Safari\//.test(u) ? "Safari" : u.split(/[/ ]/)[0], o = /iPhone|iPad/.test(u) ? "iPhone or iPad" : /Android/.test(u) ? "Android" : /Windows/.test(u) ? "Windows" : /Mac OS/.test(u) ? "Mac" : /Linux/.test(u) ? "Linux" : ""; return o ? `${b} on ${o}` : b; };
export default function Account() {
  const me = useMe(), sessions = useGet<Session[]>("/me/sessions"), end = useAct((id: string) => api.del(`/me/sessions/${id}`), { done: (_, id) => (id === "others" ? "All other browsers were signed out" : "Signed out") }), [change, setChange] = useState(false), [more, setMore] = useState(false), [theme, setTheme] = useTheme();
  return (
    <Page title="Your account" about="How you sign in, and how this dashboard looks for you.">
      <Load q={me}>{({ user: u, workspace: w }) => (
        <div>
          <Section title="You" about="An administrator can change the name and the role.">
            <div className="rounded-lg border bg-surface"><div className="flex flex-wrap items-center gap-4 border-b p-5"><Avatar name={u.full_name || u.email} className="size-14 text-lg" /><div className="min-w-0 flex-1 basis-52"><p className="text-lg font-medium wrap-anywhere">{u.full_name}</p><p className="text-ink-2 wrap-anywhere">{u.email}</p></div><Tag>{ROLE[u.role]?.[0] ?? u.role}</Tag></div><Rows className="gap-y-4 p-5 sm:grid-cols-[10rem_1fr]" items={[["Workspace", w.name], ["You may", ROLE[u.role]?.[1]], ["Here since", date(u.created_at)], ["Last sign-in", u.last_login_at && ago(u.last_login_at)]]} /></div>
          </Section>
          <Section title="Signing in" about={u.auth_method === "local_password" ? "A second step keeps out who learned your password." : "You sign in with your company account."}>
            {u.auth_method === "local_password" ? <Lines><Line name="Password" about={u.password_changed_at ? `Last changed ${ago(u.password_changed_at)}` : "Not changed since the account was made"}><Button onClick={() => setChange(true)}>Change password</Button></Line><li className="px-5 py-4"><p className="mb-2 text-sm text-ink-2">Second step</p><SecondStep /></li></Lines> : <Lines><Line name="Company sign-in" about="Its password and second step are managed there."><Badge tone="good">On</Badge></Line></Lines>}
          </Section>
          <Section title="Look" about="Kept in this browser."><Segmented label="Look" value={theme} onChange={setTheme} items={[{ key: "light", label: <span className="flex items-center gap-1.5"><Sun className="size-4" />Light</span> }, { key: "dark", label: <span className="flex items-center gap-1.5"><Moon className="size-4" />Dark</span> }, { key: "system", label: <span className="flex items-center gap-1.5"><Monitor className="size-4" />Like the device</span> }]} /></Section>
          <Section title="Where you are signed in" about="Sign out what you do not know, then change your password." actions={(sessions.data?.length ?? 0) > 1 && <Button size="sm" busy={end.isPending && end.variables === "others"} onClick={() => end.mutate("others")}>Sign out everywhere else</Button>}>
            <Load q={sessions}>{(d) => <><ul className="divide-y rounded-lg border bg-surface">{[...d].sort((a, b) => Number(b.is_current) - Number(a.is_current)).slice(0, more ? 100 : 5).map((s) => <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5"><Tile icon={/iPhone|Android/.test(s.user_agent ?? "") ? DeviceMobileIcon : DesktopIcon} /><div className="min-w-0 flex-1"><p className="font-medium">{browser(s.user_agent)}</p><p className="text-sm text-ink-2">{s.ip}, last used {ago(s.last_seen_at)}</p></div>{s.is_current ? <Badge tone="good">This browser</Badge> : <Button size="sm" onClick={() => end.mutate(s.id)}>Sign out</Button>}</li>)}</ul>{d.length > 5 && !more && <Button size="sm" look="quiet" className="mt-3" onClick={() => setMore(true)}>Show all {d.length}</Button>}</>}</Load>
          </Section>
        </div>)}</Load>
      <Dialog open={change} onClose={() => setChange(false)} title="Change your password"><PasswordForm onDone={() => setChange(false)} /></Dialog>
    </Page>
  );
}
