"use client";
import { ChartLineUpIcon, KeyIcon, PlugsConnectedIcon, ShieldWarningIcon } from "@phosphor-icons/react";
import { Copy, MoreHorizontal, Users, Waypoints } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { ago, dayMonth, int, percent, plural } from "@/lib/format";
import { copyText, useCan, useGet, useNames, useParam } from "@/lib/hooks";
import type { Rec } from "@/lib/types";
import { Lines } from "@/components/charts";
import { Command } from "@/components/command";
import { BandBadge, Face, Severity, Status, TypeTag } from "@/components/labels";
import { OwnerDialog } from "@/components/lists";
import { ChangeList } from "@/components/changes";
import { Bindings, CallList, Checks, Creds, Facts, Holders, Links, Roles, Rules } from "@/components/record";
import { Pillars } from "@/components/score";
import { Change, Stats, type Stat } from "@/components/stats";
import { Badge, Button, Empty, IconButton, LinkButton, Load, Menu, Page, Panel, Tabs, Ring } from "@/components/ui";

const BACK: Record<string, [string, string]> = { credential: ["/credentials", "Credentials"], access_role: ["/roles", "Roles"], group: ["/groups", "Groups"], resource: ["/resources", "Resources"] };
export default function RecordPage() {
  const { id } = useParams<{ id: string }>(), q = useGet<Rec>(`/records/${id}`, undefined, { keep: false });
  return <Load q={q} page>{(r) => <View r={r} />}</Load>;
}
function View({ r }: { r: Rec }) {
  const [tab, setTab] = useParam("tab", "overview"), [owner, setOwner] = useState(false), can = useCan(), n = useNames(), person = r.head.identity_class === "human", p = r.posture, back = BACK[r.kind] ?? (person ? ["/people", "People"] : ["/identities", "Identities"]);
  const failing = r.checks.filter((c) => c.status === "fail"), creds = r.credentials ?? [], roles = r.roles ?? [], rules = r.entitlements ?? [], bindings = r.bindings ?? [], holders = r.holders ?? [], leaks = r.leaks ?? [], access = r.kind === "principal" || r.kind === "access_role" || r.kind === "group";
  const stats: Stat[] = p ? [
    { key: "s", label: "Score", icon: ChartLineUpIcon, value: Math.round(p.score), spark: <Ring value={p.score} color={`var(--band-${p.band})`} className="size-11" />, change: <Change by={p.score_change_30d} digits={1} about="in 30 days" />, note: <BandBadge value={p.band} /> },
    { key: "f", label: "To fix", icon: ShieldWarningIcon, value: p.checks_failed, note: `of ${p.checks_evaluated} guardrails` },
    ...(r.kind === "principal" ? [{ key: "c", label: "Credentials", icon: KeyIcon, value: creds.length, note: creds.some((c) => c.is_exposed) ? "One is exposed" : creds.length ? "Signs in with them" : "None stored" }] : []),
    { key: "l", label: "Relationships", icon: PlugsConnectedIcon, value: r.counts.uses + r.counts.used_by, note: `${int(r.counts.uses)} out, ${int(r.counts.used_by)} in` },
  ] : [];
  return (
    <Page wide back={{ href: back[0], label: back[1] }} face={<Face platform={r.platform} type={r.head.type} person={person} name={r.name} className="size-12" />} title={<span className="break-words">{r.name}</span>} about={<span className="flex flex-wrap items-center gap-2"><span><TypeTag type={r.head.type} platform={r.platform} /> in <Link href={`/integrations/${r.connection.id}`} className="hover:underline">{n.short(r.platform)}, {r.connection.name}</Link></span>{Boolean(r.head.is_privileged) && <Badge tone="bad">Administrator</Badge>}</span>}
      actions={<><LinkButton href={`/graph?focus=${r.id}`}><Waypoints />Access graph</LinkButton>{can("write") && r.kind !== "group" && <Button onClick={() => setOwner(true)}><Users />Set the owner</Button>}<Menu trigger={<IconButton label="More"><MoreHorizontal /></IconButton>} items={[{ label: "Copy its id", icon: <Copy />, onSelect: () => copyText(String(r.head.native_id ?? r.id), "Id copied") }]} /></>}>
      {stats.length > 0 && <Stats label="In numbers" items={stats} className="mb-5" />}
      <Tabs label={`About ${r.name}`} value={tab} onChange={setTab} items={[{ key: "overview", label: "Overview" }, ...(r.checks.length ? [{ key: "guardrails", label: "Guardrails", count: failing.length }] : []), ...(access ? [{ key: "access", label: r.kind === "principal" ? "Permissions" : r.kind === "group" ? "Members" : "Permissions and holders", count: r.kind === "principal" ? roles.length + rules.length : holders.length }] : []), { key: "links", label: "Relationships", count: r.counts.uses + r.counts.used_by }, ...(r.kind === "principal" && !person ? [{ key: "credentials", label: "Credentials", count: creds.length }] : []), ...(r.kind === "principal" ? [{ key: "activity", label: "Activity", count: r.counts.activity }] : []), { key: "changes", label: "Changes", count: r.counts.changes }, ...(r.kind === "principal" ? [{ key: "raw", label: "Raw data" }] : [])]} />
      <div className="mt-5">
        {tab === "overview" && (
          <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_24rem]">
            <div className="grid grid-cols-1 gap-5">
              {p && <Panel title={failing.length ? `${plural(failing.length, "thing")} to fix` : "Nothing to fix"} about={p.why_this_score} actions={failing.length > 4 && <Button size="sm" look="quiet" onClick={() => setTab("guardrails")}>All</Button>}>{failing.length > 0 ? <Checks items={failing.slice(0, 4)} /> : <Checks items={r.checks} />}</Panel>}
              {!p && r.checks.length > 0 && <Panel title={failing.length ? `${plural(failing.length, "thing")} to fix` : "Nothing to fix"} about={person ? "People get no score, but what is wrong with their sign-in or their rights is listed here." : undefined}><Checks compact items={r.checks} /></Panel>}
              {leaks.length > 0 && <Panel title="Found in source code" actions={<LinkButton size="sm" look="quiet" href="/exposure">Credential exposure</LinkButton>}><ul className="space-y-3">{(leaks as unknown as { id: string; repository_path: string; file_path: string; line_number: number | null; detected_at: string }[]).map((l) => <li key={l.id}><p className="font-medium">{l.repository_path}</p><p className="break-all text-ink-2">{l.file_path}{l.line_number && `, line ${l.line_number}`}, found {ago(l.detected_at)}</p></li>)}</ul></Panel>}
              {r.trend.length > 1 && <Panel title="Score over 90 days"><Lines label={`Score of ${r.name} over 90 days`} data={r.trend} series={[{ key: "score", label: "Score", color: "var(--series-1)" }]} min={0} max={100} height={190} when={dayMonth} band={[80, 100, "Healthy"]} /></Panel>}
              {!p && access && r.kind !== "principal" && <Panel title={r.kind === "group" ? "Members" : "Held by"}>{holders.length ? <Holders items={holders.slice(0, 12)} platform={r.platform} /> : <Empty title="Nobody" className="py-6" />}</Panel>}
              {!p && !(access && r.kind !== "principal") && <Panel title="Relationships"><Links id={r.id} /></Panel>}
            </div>
            <div className="grid grid-cols-1 gap-5">
              <Panel title="Details"><Facts r={r} className="grid-cols-[9.5rem_minmax(0,1fr)] gap-x-3 gap-y-4" /></Panel>
              {p && Object.keys(p.pillar_scores).length > 1 && <Panel title="What the score is made of"><Pillars plain items={Object.entries(p.pillar_scores).map(([k, v]) => ({ pillar: k, name: n.pillar(k), score: v.score }))} /></Panel>}
              {r.behaviour && <Panel title="Genome" actions={<LinkButton size="sm" look="quiet" href={`/genome/${r.id}`}>Open</LinkButton>}><div className="flex items-center gap-3"><Status value={r.behaviour.status} /><span className="text-ink-2">{r.behaviour.status === "learning" ? `${r.behaviour.days_seen} of ${r.behaviour.days_needed} days seen` : `${Math.round(r.behaviour.daily_mean)} calls a day, ${percent(Math.round(r.behaviour.error_rate * 1000) / 10)} fail`}</span></div>{r.behaviour.anomalies > 0 && <p className="mt-3">{plural(r.behaviour.anomalies, "unusual thing")} in 30 days</p>}</Panel>}
              {r.alerts.length > 0 && <Panel title="Alerts"><ul className="space-y-3.5">{r.alerts.map((a) => <li key={a.id}><Link href={`/notifications/alerts?open=${a.id}`} className="font-medium hover:underline">{a.title}</Link><p className="mt-0.5 flex items-center gap-3 text-sm text-ink-2"><Severity value={a.severity} />{ago(a.created_at)}</p></li>)}</ul></Panel>}
              {r.plans.length > 0 && <Panel title="Fixes"><ul className="space-y-3.5">{r.plans.map((x) => <li key={x.id}><Link href={`/plans/${x.id}`} className="font-medium hover:underline">{x.title}</Link><p className="mt-1 flex items-center gap-2.5 text-sm text-ink-2"><Status value={x.status} />{ago(x.created_at)}</p></li>)}</ul></Panel>}
            </div>
          </div>
        )}
        {tab === "guardrails" && <Panel><Checks items={r.checks} /></Panel>}
        {tab === "access" && <div className="grid grid-cols-1 gap-5">
          {roles.length > 0 && <Panel title="Roles it holds"><Roles items={roles} /></Panel>}
          {holders.length > 0 && <Panel title={r.kind === "group" ? "Members" : "Held by"}><Holders items={holders} platform={r.platform} /></Panel>}
          {r.kind !== "group" && <Panel title="What it may do" body={rules.length ? "p-0" : undefined}><Rules items={rules} /></Panel>}
          {bindings.length > 0 && <Panel title="Who may act as it" about="Workloads that run with it, and callers from outside that it trusts."><Bindings items={bindings} /></Panel>}
        </div>}
        {tab === "links" && <Panel><Links id={r.id} /></Panel>}
        {tab === "credentials" && <Panel body={creds.length ? "p-0" : undefined}><Creds items={creds} platform={r.platform} /></Panel>}
        {tab === "activity" && <Panel body="p-0"><CallList id={r.id} /></Panel>}
        {tab === "changes" && <Panel><ChangeList id={r.id} /></Panel>}
        {tab === "raw" && <Raw id={r.id} />}
      </div>
      <OwnerDialog ids={[r.id]} now={{ team: r.head.owner_team, contact: r.head.owner_contact }} open={owner} onClose={() => setOwner(false)} />
    </Page>
  );
}
function Raw({ id }: { id: string }) {
  const q = useGet<{ raw: unknown }>(`/identities/${id}`);
  return <Panel title="As the platform returned it" about="Kept for proof. Secret values are left out when it is read."><Load q={q}>{(d) => d.raw && Object.keys(d.raw).length ? <Command label="raw data">{JSON.stringify(d.raw, null, 2)}</Command> : <Empty title="No raw data kept" className="py-6" />}</Load></Panel>;
}
