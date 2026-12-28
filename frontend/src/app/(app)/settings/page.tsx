"use client";
import { ArrowRightIcon, CheckCircleIcon, CopyIcon, CrownIcon, DeviceMobileIcon, HourglassIcon, PlugIcon, QuestionIcon, ShieldSlashIcon, WarningIcon, type Icon } from "@phosphor-icons/react";
import Link from "next/link";
import { ago, date, int, plural } from "@/lib/format";
import { copyText, useCan, useGet, useMe } from "@/lib/hooks";
import type { Entry, PageOf, Workspace } from "@/lib/types";
import { did, Sign } from "@/components/did";
import { ROLE, Who } from "@/components/labels";
import { PLACES } from "@/components/places";
import { Badge, Empty, IconButton, LinkButton, Load, Page, Panel, Tile } from "@/components/ui";

type Todo = { key: string; icon: Icon; hue: number; title: string; text: string; to: string; label: string };
/** What an administrator should look after, the most urgent first. */
function todos(w: Workspace, can: (c: "users" | "integrations" | "policies") => boolean) {
  const p = w.people, c = w.connections, out: (Todo | false)[] = [
    !c.total && { key: "none", icon: PlugIcon, hue: 262, title: "Connect the first platform", text: "Without one there is nothing to look at.", to: "/integrations?view=all", label: "Choose one" },
    c.bad > 0 && { key: "bad", icon: WarningIcon, hue: 25, title: `${plural(c.bad, "connection")} cannot be read`, text: "Its identities are shown as they were at the last good read.", to: "/integrations?status=bad", label: "Repair" },
    !w.example && p.admins === 1 && { key: "admin", icon: CrownIcon, hue: 62, title: "There is one administrator", text: "If that person is away, nobody can add people or repair a connection.", to: can("users") ? "/users" : "/access", label: "Add a second" },
    !w.example && p.password_only > 0 && !w.mfa_required && { key: "mfa", icon: DeviceMobileIcon, hue: 62, title: `${plural(p.password_only, "person", "people")} sign in with only a password`, text: "A code from the phone keeps out who learned a password.", to: "/settings/security", label: "Require a code" },
    w.trusted.unknown > 0 && { key: "strangers", icon: QuestionIcon, hue: 25, title: `${plural(w.trusted.unknown, "account")} of others that nobody knows`, text: "They can use identities of yours. Say who they are, or take it away.", to: "/trusted", label: "Look" },
    c.part > 0 && { key: "part", icon: WarningIcon, hue: 62, title: `${plural(c.part, "connection")} read only in part`, text: "A right is missing on the platform, so a part is not seen.", to: "/integrations?status=degraded", label: "Look" },
    w.guardrails.off > 0 && { key: "off", icon: ShieldSlashIcon, hue: 232, title: `${plural(w.guardrails.off, "guardrail")} switched off`, text: "Nothing is found there. Check now and then whether the reason still holds.", to: "/guardrails?state=off", label: "Look" },
    !w.example && p.quiet > 0 && { key: "quiet", icon: HourglassIcon, hue: 232, title: `${plural(p.quiet, "person", "people")} not here for 30 days`, text: "Who does not need this workspace should not be able to sign in.", to: "/users", label: "Look" },
  ];
  return out.filter((x) => x !== false);
}
/** What each page of the settings says about itself today. */
const now = (w: Workspace): Record<string, string> => ({
  "/settings/general": w.name, "/settings/security": w.mfa_required ? "Everybody needs a second step" : w.sso ? `Company sign-in with ${w.sso.name}` : "Password, second step by choice",
  "/integrations": w.connections.total ? `${plural(w.connections.total, "connection")}, ${w.connections.bad ? `${int(w.connections.bad)} cannot be read` : "all readable"}` : "Nothing connected", "/trusted": `${int(w.trusted.known)} known, ${int(w.trusted.unknown)} unknown`,
  "/users": `${plural(w.people.active, "person", "people")}, ${plural(w.people.admins, "administrator")}`, "/access": "4 roles", "/audit": "Every sign-in and change", "/account": "Password, second step, look",
});
export default function Settings() {
  const q = useGet<Workspace>("/workspace"), me = useMe().data!, can = useCan(), seen = useGet<PageOf<Entry>>("/audit", { area: "workspace,user,connection,trusted,check,plan,finding,report,record,investigation", page_size: 6 });
  const pages = PLACES.find((p) => p.menu)!.items.filter((i) => i.href !== "/settings" && (!i.need || can(i.need)));
  return (
    <Page title="Overview" about="This workspace, what it needs, and where everything is set.">
      <Load q={q}>{(w) => {
        const todo = todos(w, can), at = now(w);
        return (
          <div className="space-y-5">
            <Panel body="p-0">
              <div className="flex flex-wrap items-center gap-4 border-b px-5 py-5"><span aria-hidden className="grid size-12 shrink-0 place-items-center rounded-md border bg-soft text-lg font-semibold">{w.name.split(/\s+/).slice(0, 2).map((x) => x[0]).join("").toUpperCase()}</span><div className="min-w-0 flex-1"><p className="text-lg font-medium wrap-anywhere">{w.name}</p><p className="text-ink-2">{w.example ? "Example company, nothing here is real" : `Since ${date(w.created_at)}`}</p></div><LinkButton href="/settings/general">Open</LinkButton></div>
              <dl className="grid gap-px overflow-hidden rounded-b-[11px] bg-line sm:grid-cols-2 xl:grid-cols-4 [&>div]:bg-surface [&>div]:px-5 [&>div]:py-4 [&_dt]:text-sm [&_dt]:text-ink-3">
                <div><dt>Sign-in name</dt><dd className="mt-0.5 flex items-center gap-1 font-medium">{w.slug}<IconButton label="Copy" className="size-7 max-md:size-9 [&_svg]:size-4" onClick={() => copyText(w.slug)}><CopyIcon /></IconButton></dd></div>
                <div className="min-w-0"><dt>Workspace ID</dt><dd className="mt-0.5 flex items-center gap-1 font-medium"><span className="min-w-0 truncate" title={w.id}>{w.id}</span><IconButton label="Copy" className="size-7 max-md:size-9 [&_svg]:size-4" onClick={() => copyText(w.id)}><CopyIcon /></IconButton></dd></div>
                <div><dt>Your role</dt><dd className="mt-1 font-medium">{ROLE[me.user.role]?.[0]}</dd></div>
                <div><dt>Second step</dt><dd className="mt-1 font-medium">{w.mfa_required ? "Needed by everybody" : `${int(w.people.second_step)} of ${plural(w.people.active, "person", "people")}`}</dd></div>
              </dl>
            </Panel>
            <div className="grid gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
              <Panel title={<span className="flex items-center gap-2">Worth doing{todo.length > 0 && <Badge>{todo.length}</Badge>}</span>} body={todo.length ? "p-0" : undefined}>
                {!todo.length ? <Empty title="Everything is in order" className="py-6" icon={CheckCircleIcon}>Every connection is read, and people sign in safely.</Empty> : <ul className="divide-y border-t">{todo.slice(0, 6).map((t) => <li key={t.key} className="group relative flex items-center gap-3.5 px-5 py-3.5 transition-colors hover:bg-soft"><Tile icon={t.icon} hue={t.hue} /><div className="min-w-0 flex-1"><p className="font-medium">{t.title}</p><p className="text-sm text-ink-2">{t.text}</p></div><Link href={t.to} className="flex shrink-0 items-center gap-1 text-sm font-medium text-brand-ink after:absolute after:inset-0"><span className="max-sm:sr-only">{t.label}</span><ArrowRightIcon aria-hidden className="size-4 transition-transform group-hover:translate-x-0.5" /></Link></li>)}</ul>}
              </Panel>
              <Panel title="Done last" about={can("audit.all") ? undefined : "By you"} actions={<LinkButton size="sm" look="quiet" href="/audit">Audit log</LinkButton>}>
                <Load q={seen}>{(d) => !d.data.length ? <Empty title="Nothing yet" className="py-6" /> : <ul className="space-y-3.5">{d.data.map((e) => <li key={e.id} className="flex items-center gap-3"><Sign action={e.action} className="size-8" /><div className="min-w-0 flex-1"><p className="truncate font-medium">{did(e.action)}</p><p className="truncate text-sm text-ink-2">{e.target_name || "This workspace"}</p></div><span className="shrink-0 text-right text-sm text-ink-2"><Who value={e.actor_email} bare /><span className="block text-ink-3">{ago(e.at)}</span></span></li>)}</ul>}</Load>
              </Panel>
            </div>
            <section aria-label="All settings"><h2 className="mb-3 text-md">All settings</h2>
              <ul className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-4">{pages.map((i) => <li key={i.href} className="lift relative flex items-start gap-3.5 rounded-lg border bg-surface p-4"><Tile icon={i.icon} /><div className="min-w-0"><Link href={i.href} className="font-medium after:absolute after:inset-0">{i.label}</Link><p className="truncate text-sm text-ink-2" title={at[i.href]}>{at[i.href]}</p></div></li>)}</ul>
            </section>
          </div>
        );
      }}</Load>
    </Page>
  );
}
