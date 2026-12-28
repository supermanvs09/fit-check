"use client";
import { CheckSquareOffsetIcon, CrownSimpleIcon, FingerprintIcon, KeyIcon, MagnifyingGlassIcon, PlugsConnectedIcon, PulseIcon, ShieldCheckIcon, UserFocusIcon, UserMinusIcon } from "@phosphor-icons/react";
import { ArrowRight, RefreshCw } from "lucide-react";
import Link from "next/link";
import { PlatformTile } from "@/components/brand";
import { Lines } from "@/components/charts";
import { Deck } from "@/components/deck";
import { Gauge } from "@/components/gauge";
import { Score } from "@/components/labels";
import { Open, Wins } from "@/components/score";
import { Start } from "@/components/start";
import { troubled } from "@/components/side";
import { Change, Stats } from "@/components/stats";
import { useMine } from "@/components/todo";
import { useTrends } from "@/components/trends";
import { Button, LinkButton, Load, Loading, Page, Panel, Rows, type Row } from "@/components/ui";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { ago, human, int, plural, short } from "@/lib/format";
import { useAct, useCan, useConnections, useHome, useMe, useNames, useScope } from "@/lib/hooks";
import type { Home } from "@/lib/types";

/** The score as a half circle, how it moved, and what is open. */
function Posture({ h }: { h: Home }) {
  const p = h.posture, first = p.trend.find((t) => t.score !== null)?.score ?? null, by = p.score !== null && first !== null ? p.score - first : null;
  return (
    <Panel title="Posture score" actions={<LinkButton size="sm" look="quiet" href="/posture">Details</LinkButton>} className="flex flex-col" body="flex flex-1 flex-col justify-between gap-6 pt-6">
      <Gauge score={p.score} grade={p.grade} note={p.score === null ? "Connect a platform to get your first score." : by !== null && Math.abs(by) >= 0.1 ? <span className="inline-flex items-center gap-1.5"><Change by={by} digits={1} about="Compared with 30 days ago" />in 30 days</span> : "No change in 30 days"} />
      <div>
        <Open counts={p.open} />
        <p className="mt-3 text-center text-sm text-ink-2">{int(p.new_last_7d)} new and {int(p.resolved_last_7d)} fixed in 7 days</p>
      </div>
    </Panel>
  );
}

const waits = (h: Home) => { const w = h.waiting; return w.alerts + w.plans_review + w.plans_apply + w.anomalies + w.leaks; };
const say = (h: Home, mine: number) => { const w = h.waiting, n = w.critical_alerts; return n ? `${plural(n, "critical alert")} ${n === 1 ? "needs" : "need"} attention now.` : mine ? `${plural(mine, "thing")} ${mine === 1 ? "is" : "are"} assigned to you.` : w.plans_review ? `${plural(w.plans_review, "fix", "fixes")} ${w.plans_review === 1 ? "waits" : "wait"} for your approval.` : waits(h) ? `${plural(waits(h), "decision")} ${waits(h) === 1 ? "waits" : "wait"} for the team, none of them critical.` : "Nothing needs you right now."; };
/** Questions people ask every day. Each opens a list that answers it. */
const ASK: [string, string][] = [["Administrators nobody owns", "/identities?privileged=1&unowned=1"], ["Keys older than a year", "/credentials?older=365"], ["Not used for 90 days", "/identities?idle=90"], ["Secrets in plain text", "/credentials?plain=1"]];
/** Where things stand, in one sentence and a few facts, and the way to anything else. */
function Brief({ h }: { h: Home }) {
  const c = h.counts, can = useCan(), bad = h.connections.filter(troubled), inTrouble = h.connections[0]?.trouble ?? 0, all = h.connections[0]?.of ?? 0, link = "hover:underline", w = h.waiting, mine = useMine();
  const scan = useAct(() => api.post<{ new_findings: number; resolved_findings: number }>("/posture/scan", {}), { done: (r) => `Assessed. ${int(r?.new_findings ?? 0)} new, ${int(r?.resolved_findings ?? 0)} fixed` });
  return (
    <section aria-label="Where things stand" className="flex flex-col rounded-lg border bg-surface p-5 md:p-6">
      <div className="flex items-center gap-3">
        <span aria-hidden className="relative grid size-11 shrink-0 place-items-center rounded-[28%] bg-[#1c1c1c] text-white dark:ring-1 dark:ring-line-strong"><ShieldCheckIcon weight="fill" className="size-6" /><span className={cn("absolute -bottom-[3px] -right-[3px] size-3.5 rounded-full border-2 border-surface", bad.length ? "bg-bad" : "bg-good")} /></span>
        <div className="min-w-0 flex-1"><p className="text-md font-medium">Your identities</p><p className="truncate text-sm text-ink-2">{h.posture.computed_at ? `${int(h.posture.subjects)} assessed, ${ago(h.posture.computed_at)}` : "Not assessed yet"}</p></div>
        {can("operate") && <Button busy={scan.isPending} onClick={() => scan.mutate()}><RefreshCw />Assess now</Button>}
      </div>
      <p className="mt-6 text-[1.5rem] font-medium leading-[2rem] tracking-[-0.016em] text-balance max-md:text-[1.3rem] max-md:leading-[1.7rem]">{say(h, mine.total)}</p>
      <Rows className="mb-6 mt-5 gap-y-4 sm:grid-cols-[11rem_1fr]" items={[
        ...(mine.can && mine.ready ? [["Assigned to you", <span key="m">{!mine.total ? <span className="text-ink-2">Nothing right now</span> : ([[mine.count.findings, "finding", "findings", "/findings?mine=me"], [mine.count.alerts, "alert", "alerts", "/notifications/alerts?mine=me"], [mine.count.plans, "fix", "fixes", "/plans?mine=1"]] as const).filter(([n]) => n > 0).map(([n, a, b, to], i) => <span key={to}>{i > 0 && ", "}<Link href={to} className={link}><b className="font-medium">{int(n)}</b> {n === 1 ? a : b}</Link></span>)}</span>, UserFocusIcon] as Row] : []),
        ["Waits for the team", <span key="d">{!waits(h) ? "Nothing" : ([[w.alerts, "alert", "alerts", "/notifications/alerts"], [w.plans_review, "fix to approve", "fixes to approve", "/plans"], [w.plans_apply, "fix to carry out", "fixes to carry out", "/plans?status=approved"], [w.anomalies, "anomaly", "anomalies", "/genome/unusual"], [w.leaks, "exposed secret", "exposed secrets", "/exposure"]] as const).filter(([n]) => n > 0).map(([n, a, b, to], i) => <span key={to}>{i > 0 && ", "}<Link href={to} className={link}><b className="font-medium">{int(n)}</b> {n === 1 ? a : b}</Link></span>)}</span>, CheckSquareOffsetIcon],
        ["Reading", bad.length ? <span key="r"><Link href="/integrations" className={cn(link, "text-bad-ink")}>{bad.slice(0, 2).map((b) => b.name).join(", ")}{inTrouble > 2 && ` and ${int(inTrouble - 2)} more`} cannot be read</Link>{all > inTrouble && <>, the other {int(all - inTrouble)} are up to date</>}</span> : `All ${int(all)} connections are up to date`, PlugsConnectedIcon],
        ["Activity", `${short(c.events_24h)} calls in the last 24 hours`, PulseIcon],
      ] as Row[]} />
      <span className="flex-1" />
      <button type="button" onClick={() => dispatchEvent(new Event("find"))} className="flex h-[52px] w-full items-center gap-3 rounded-md border border-line-strong pl-4 pr-1.5 text-left text-md text-ink-3 transition-colors hover:border-ink-3"><MagnifyingGlassIcon className="size-5 shrink-0 text-ink-2" /><span className="min-w-0 flex-1 truncate">Find an identity, a key, a control or a page</span><span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-[8px] bg-sunken text-ink-2"><ArrowRight className="size-4" /></span></button>
      <ul className="mt-3 flex flex-wrap gap-2">{ASK.map(([label, to]) => <li key={to}><Link href={to} className="block rounded-sm bg-sunken px-2.5 py-1.5 text-sm text-ink-2 transition-colors hover:bg-active hover:text-ink">{label}</Link></li>)}</ul>
    </section>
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
    <Panel title="Platforms" about={`${plural(h.connections[0]?.of ?? 0, "connection")}, weakest first`} actions={<LinkButton size="sm" look="quiet" href="/integrations">All</LinkButton>} body="pt-3 pb-3 px-3">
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
  return (
    <section aria-label="What to do next" className="rounded-lg border bg-surface">
      <div className="flex flex-wrap items-center gap-4 border-b p-5 md:px-6"><span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-[28%] bg-good-soft text-good-ink"><ShieldCheckIcon weight="fill" className="size-6" /></span><div className="min-w-0 flex-1 basis-56"><h2 className="text-lg">You are all caught up</h2><p className="text-ink-2">{h.wins.length ? "Nothing waits for a decision. With time to spare, these raise the score most." : "Nothing waits for a decision, and nothing is left that would raise the score."}</p></div><LinkButton href="/findings">All findings</LinkButton></div>
      {h.wins.length > 0 && <div className="px-5 py-3 md:px-6"><Wins items={h.wins.slice(0, 5)} /></div>}
    </section>
  );
}
/** From what needs a person, over what is worth doing, to what is good to know. */
function Everything({ h }: { h: Home }) {
  const c = h.counts, move = useTrends(), calm = h.todo.length === 0;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <Brief h={h} />
      <Posture h={h} />
      <Stats className="lg:col-span-2" label="Inventory" items={[
        { key: "n", label: "Non-human identities", icon: FingerprintIcon, value: int(c.identities), note: c.identities_new ? `${int(c.identities_new)} new in 30 days` : "None new in 30 days", href: "/identities", ...move("identities") },
        { key: "p", label: "Administrators", icon: CrownSimpleIcon, value: int(c.privileged), note: "Full control", href: "/identities?privileged=1", ...move("privileged", "down", "var(--series-2)") },
        { key: "o", label: "No owner", icon: UserMinusIcon, value: int(c.unowned), note: "Nobody to ask", href: "/identities?unowned=1", ...move("unowned", "down", "var(--good)") },
        { key: "k", label: "Credentials", icon: KeyIcon, value: int(c.credentials), note: c.expiring ? `${int(c.expiring)} expire in 30 days` : "None expire soon", href: "/credentials", ...move("credentials") },
      ]} />
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-4">
        <Deck items={h.todo} waiting={waits(h)} calm={<Next h={h} />} />
        {!calm && <Panel title="Biggest gains" about="What raises the score most for the least work" actions={<LinkButton size="sm" look="quiet" href="/posture">Posture</LinkButton>} body="pt-3 pb-3"><Wins items={h.wins.slice(0, 4)} /></Panel>}
        <Panel title="Calls by these identities" about="Per day" actions={<LinkButton size="sm" look="quiet" href="/activity">Activity</LinkButton>}>{h.calls.every((d) => !d.total) ? <p className="text-ink-2">No activity has been read yet.</p> : <Lines area height={190} label="Calls per day" data={h.calls.map((d) => ({ date: d.date, ok: d.total - d.denied, denied: d.denied }))} series={[{ key: "ok", label: "Allowed", color: "var(--series-1)" }, { key: "denied", label: "Refused", color: "var(--series-2)" }]} />}</Panel>
      </div>
      <div className="grid content-start gap-4">
        <Connected h={h} />
        <Expiring h={h} />
        <Changes h={h} />
      </div>
    </div>
  );
}

export default function HomePage() {
  const q = useHome(), me = useMe().data!, first = me.user.full_name.split(" ")[0], hour = new Date().getHours(), scope = useScope(), n = useNames(), list = useConnections().data;
  const title = `${hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening"}, ${first}`;
  if (list && !list.length) return <Start title={title} />;
  return (
    <Page wide title={title} about={scope.all || !scope.ready ? undefined : <>You see {scope.platforms.length ? scope.platforms.map(n.platform).join(", ") : `${scope.connections.length} chosen connections`} only. <button type="button" className="text-brand-ink hover:underline" onClick={() => scope.set({})}>Show everything</button></>}>
      <Load page q={q} skeleton={<div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]"><Panel><Loading rows={6} className="p-0" /></Panel><Panel title="Posture score"><Loading rows={5} className="p-0" /></Panel></div>}>{(h) => <Everything h={h} />}</Load>
    </Page>
  );
}
