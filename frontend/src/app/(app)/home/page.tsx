"use client";
import { CrownSimpleIcon, FingerprintIcon, KeyIcon, PlugsConnectedIcon, ShieldCheckIcon, UserMinusIcon } from "@phosphor-icons/react";
import { RefreshCw } from "lucide-react";
import Link from "next/link";
import { Apps } from "@/components/apps";
import { PlatformTile } from "@/components/brand";
import { Deck } from "@/components/deck";
import { Gauge } from "@/components/gauge";
import { Ongoing } from "@/components/incident";
import { Score } from "@/components/labels";
import { Open, Wins } from "@/components/score";
import { Start } from "@/components/start";
import { troubled } from "@/components/side";
import { Change, Stats } from "@/components/stats";
import { useMine } from "@/components/todo";
import { useTrends } from "@/components/trends";
import { Button, LinkButton, Load, Loading, Page, Panel } from "@/components/ui";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { ago, human, int, plural } from "@/lib/format";
import { useAct, useCan, useConnections, useHome, useMe, useNames, useScope } from "@/lib/hooks";
import type { Home } from "@/lib/types";

/** The score as a half circle, how it moved, and what is open. */
function Posture({ h }: { h: Home }) {
  const p = h.posture, first = p.trend.find((t) => t.score !== null)?.score ?? null, by = p.score !== null && first !== null ? p.score - first : null;
  return (
    <Panel title="Posture score" actions={<LinkButton size="sm" look="quiet" href="/posture">Details</LinkButton>} className="flex flex-col" body="flex flex-1 flex-col gap-6 pt-6">
      <div className="my-auto"><Gauge score={p.score} grade={p.grade} note={p.score === null ? "Connect a platform to get your first score." : by !== null && Math.abs(by) >= 0.1 ? <span className="inline-flex items-center gap-1.5"><Change by={by} digits={1} about="Compared with 30 days ago" />in 30 days</span> : "No change in 30 days"} /></div>
      <div>
        <Open counts={p.open} />
        <p className="mt-3 text-center text-sm text-ink-2">{int(p.new_last_7d)} new and {int(p.resolved_last_7d)} fixed in 7 days</p>
      </div>
    </Panel>
  );
}

const waits = (h: Home) => { const w = h.waiting; return w.alerts + w.plans_review + w.plans_apply + w.anomalies + w.leaks; };
const say = (h: Home, mine: number) => { const w = h.waiting, n = w.critical_alerts; return n ? `${plural(n, "critical alert")} ${n === 1 ? "needs" : "need"} attention now.` : mine ? `${plural(mine, "thing")} ${mine === 1 ? "is" : "are"} assigned to you.` : w.plans_review ? `${plural(w.plans_review, "fix", "fixes")} ${w.plans_review === 1 ? "waits" : "wait"} for your approval.` : waits(h) ? `${plural(waits(h), "decision")} ${waits(h) === 1 ? "waits" : "wait"} for the team, none of them critical.` : "Nothing needs you right now."; };
/** Which work has my name on it, in one line under the headline. */
function Mine({ h }: { h: Home }) {
  const mine = useMine(), link = "font-medium text-ink hover:underline", all = waits(h);
  if (!mine.can || !mine.ready) return <>{plural(all, "decision")} {all === 1 ? "waits" : "wait"} for the team.</>;
  const own = ([[mine.count.findings, "finding", "findings", "/findings?mine=me"], [mine.count.alerts, "alert", "alerts", "/notifications/alerts?mine=me"], [mine.count.plans, "fix", "fixes", "/plans?mine=1"]] as const).filter(([n]) => n > 0);
  return <>{plural(all, "decision")} {all === 1 ? "waits" : "wait"} for the team. {own.length ? <>Yours: {own.map(([n, a, b, to], i) => <span key={to}>{i > 0 && ", "}<Link href={to} className={link}>{int(n)} {n === 1 ? a : b}</Link></span>)}.</> : "None has your name on it."}</>;
}
/** Whether what this page says can be trusted: when it was assessed and what cannot be read. */
function State({ h }: { h: Home }) {
  const can = useCan(), bad = h.connections.filter(troubled), inTrouble = h.connections[0]?.trouble ?? 0, all = h.connections[0]?.of ?? 0;
  const scan = useAct(() => api.post<{ new_findings: number; resolved_findings: number }>("/posture/scan", {}), { done: (r) => `Assessed. ${int(r?.new_findings ?? 0)} new, ${int(r?.resolved_findings ?? 0)} fixed` });
  return (
    <Panel body="divide-y p-0">
      <div className="flex items-center gap-3 px-5 py-3.5"><ShieldCheckIcon className="size-5 shrink-0 text-ink-2" /><span className="min-w-0 flex-1"><span className="block font-medium">{h.posture.computed_at ? `Assessed ${ago(h.posture.computed_at)}` : "Not assessed yet"}</span><span className="block text-sm text-ink-2">{int(h.posture.subjects)} identities and keys</span></span>{can("operate") && <Button size="sm" busy={scan.isPending} onClick={() => scan.mutate()}><RefreshCw />Assess</Button>}</div>
      <Link href={bad.length === 1 ? `/integrations/${bad[0].id}` : "/integrations"} className="pick group flex items-center gap-3 px-5 py-3.5"><PlugsConnectedIcon className={cn("size-5 shrink-0", bad.length ? "text-bad-ink" : "text-ink-2")} /><span className="min-w-0 flex-1"><span className="block font-medium group-hover:underline">{int(all - inTrouble)} of {int(all)} connections read</span><span className={cn("block truncate text-sm", bad.length ? "text-bad-ink" : "text-ink-2")}>{bad.length ? `${bad.slice(0, 2).map((b) => b.name).join(", ")}${inTrouble > 2 ? ` and ${int(inTrouble - 2)} more` : ""} cannot be read` : "Everything is up to date"}</span></span></Link>
    </Panel>
  );
}

function Expiring({ h }: { h: Home }) {
  return (
    <Panel title="Expires soon" actions={<LinkButton size="sm" look="quiet" href="/credentials?expires=30">All</LinkButton>} body="pt-3 pb-3 px-3">
      {!h.expiring.length ? <p className="px-2 pb-2 text-ink-2">Nothing in the next 30 days.</p> : <ul>{h.expiring.slice(0, 5).map((c) => { const at = new Date(c.expires_at); return <li key={c.id}><Link href={`/records/${c.id}`} className="item flex items-center gap-3 rounded-md px-2.5 py-2 transition-colors hover:bg-sunken"><span aria-hidden className="grid size-11 shrink-0 place-content-center rounded-md bg-sunken text-center leading-none"><span className="text-[10px] text-ink-2">{at.toLocaleDateString("en-GB", { month: "short" })}</span><span className="num mt-0.5 text-lg font-medium leading-none">{at.getDate()}</span></span><span className="min-w-0 flex-1"><span className="block truncate font-medium">{c.name}</span><span className="block truncate text-sm text-ink-2">{c.holder ?? "No holder"}, {ago(c.expires_at)}</span></span><PlatformTile name={c.platform} type={c.type} className="size-8" tip /></Link></li>; })}</ul>}
    </Panel>
  );
}
function Connected({ h }: { h: Home }) {
  const list = h.connections.slice(0, 6);
  return (
    <Panel title="Connections" about="The weakest first" actions={<LinkButton size="sm" look="quiet" href="/integrations">All</LinkButton>} body="pt-3 pb-3 px-3">
      <ul>{list.map((c) => <li key={c.id}><Link href={`/integrations/${c.id}`} className="item flex items-center gap-3 rounded-md px-2.5 py-2 transition-colors hover:bg-sunken"><PlatformTile name={c.platform} /><span className="min-w-0 flex-1"><span className="block truncate font-medium">{c.name}</span><span className={cn("block truncate text-sm", troubled(c) ? "text-bad-ink" : "text-ink-2")}>{troubled(c) ? "Cannot be read" : plural(c.identities, "identity", "identities")}</span></span><Score value={c.score} /></Link></li>)}</ul>
    </Panel>
  );
}
const DID: Record<string, string> = { created: "Added", modified: "Changed", deleted: "Removed", renamed: "Renamed" };
function Changes({ h }: { h: Home }) {
  return (
    <Panel title="Latest changes" actions={<LinkButton size="sm" look="quiet" href="/changes">All</LinkButton>} body="pt-3 pb-3 px-3">
      {!h.changes.length ? <p className="px-2 pb-2 text-ink-2">Nothing has changed since the first read.</p> : <ul>{h.changes.slice(0, 5).map((c) => <li key={c.id}><Link href={`/records/${c.object_id}`} className="item flex items-center gap-3 rounded-md px-2.5 py-2 transition-colors hover:bg-sunken"><PlatformTile name={c.platform} type={c.type} /><span className="min-w-0 flex-1"><span className="flex items-baseline justify-between gap-3"><span className="truncate font-medium">{c.name}</span><span className="shrink-0 text-sm text-ink-3">{ago(c.at)}</span></span><span className="block truncate text-sm text-ink-2">{DID[c.change_type] ?? human(c.change_type)}{c.fields?.length ? `: ${c.fields.map((f) => human(f).toLowerCase()).join(", ")}` : ""}{c.actor && `, by ${c.actor}`}</span></span></Link></li>)}</ul>}
    </Panel>
  );
}

/** What is worth doing when nothing waits: the page is never empty, it moves on to the next best thing. */
function Next({ h }: { h: Home }) {
  if (!h.wins.length) return (
    <section aria-label="What to do next" className="grid place-items-center rounded-lg border bg-surface px-6 py-16 text-center">
      <div className="max-w-sm"><span aria-hidden className="mx-auto grid size-14 place-items-center rounded-[28%] bg-good-soft text-good-ink"><ShieldCheckIcon weight="fill" className="size-7" /></span><h2 className="mt-5 text-xl">You are all caught up</h2><p className="mt-1 text-ink-2">Nothing waits for a decision, and nothing is left that would raise the score. New alerts, fixes to approve and unusual behaviour show up here.</p><LinkButton href="/fixed" className="mt-5">See what was fixed</LinkButton></div>
    </section>
  );
  return (
    <section aria-label="What to do next" className="rounded-lg border bg-surface">
      <div className="flex flex-wrap items-center gap-4 border-b p-5 md:px-6"><span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-[28%] bg-good-soft text-good-ink"><ShieldCheckIcon weight="fill" className="size-6" /></span><div className="min-w-0 flex-1 basis-56"><h2 className="text-lg">You are all caught up</h2><p className="text-ink-2">Nothing waits for a decision. With time to spare, these raise the score most.</p></div><LinkButton href="/findings">All findings</LinkButton></div>
      <div className="px-5 py-3 md:px-6"><Wins items={h.wins.slice(0, 5)} /></div>
    </section>
  );
}
/** From what needs a person, over where things stand, to what is good to know. */
function Everything({ h }: { h: Home }) {
  const c = h.counts, move = useTrends(), mine = useMine(), calm = h.todo.length === 0, many = h.apps.length > 1;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_22rem]">
      <Deck h={h} title={say(h, mine.total)} about={<Mine h={h} />} calm={<Next h={h} />} />
      <div className="flex flex-col gap-4 [&>*:first-child]:flex-1"><Posture h={h} /><State h={h} /></div>
      <Stats className="lg:col-span-2" label="Inventory" items={[
        { key: "n", label: "Non-human identities", icon: FingerprintIcon, value: int(c.identities), note: c.identities_new ? `${int(c.identities_new)} new in 30 days` : "None new in 30 days", href: "/identities", ...move("identities") },
        { key: "p", label: "Administrators", icon: CrownSimpleIcon, value: int(c.privileged), note: "Full control", href: "/identities?privileged=1", ...move("privileged", "down", "var(--series-2)") },
        { key: "o", label: "No owner", icon: UserMinusIcon, value: int(c.unowned), note: "Nobody to ask", href: "/identities?unowned=1", ...move("unowned", "down", "var(--good)") },
        { key: "k", label: "Credentials", icon: KeyIcon, value: int(c.credentials), note: c.expiring ? `${int(c.expiring)} expire in 30 days` : "None expire soon", href: "/credentials", ...move("credentials") },
      ]} />
      {many && <div className="min-w-0 lg:col-span-2"><Apps items={h.apps} /></div>}
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2 lg:col-span-2 xl:grid-cols-3 md:max-xl:[&>*:last-child:nth-child(odd)]:col-span-2">
        {!many && <Connected h={h} />}
        {!calm && <Panel title="Biggest gains" actions={<LinkButton size="sm" look="quiet" href="/posture">Posture</LinkButton>} body="px-5 pt-3 pb-3"><Wins items={h.wins.slice(0, 5)} /></Panel>}
        <Expiring h={h} />
        <Changes h={h} />
      </div>
    </div>
  );
}

export default function HomePage() {
  const q = useHome(), me = useMe().data!, first = me.user.full_name.trim().split(" ")[0], hour = new Date().getHours(), scope = useScope(), n = useNames(), list = useConnections().data;
  const title = `${hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening"}${first ? `, ${first}` : ""}`;
  if (list && !list.length) return <Start title={title} />;
  return (
    <Page wide title={title} about={scope.all || !scope.ready ? undefined : <>You see {scope.platforms.length ? scope.platforms.map(n.platform).join(", ") : `${scope.connections.length} chosen connections`} only. <button type="button" className="text-brand-ink hover:underline" onClick={() => scope.set({})}>Show everything</button></>}>
      <Load page q={q} skeleton={<div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]"><Panel><Loading rows={6} className="p-0" /></Panel><Panel title="Posture score"><Loading rows={5} className="p-0" /></Panel></div>}>{(h) => <><Ongoing urgent={h.waiting.incidents > 0} /><Everything h={h} /></>}</Load>
    </Page>
  );
}
