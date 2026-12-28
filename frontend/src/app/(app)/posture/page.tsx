"use client";
import { Download, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";
import { ago, dateTime, dayMonth, int, percent, plural } from "@/lib/format";
import { useAct, useCan, useConnections, useFilters, useGet, useNames, useParam } from "@/lib/hooks";
import type { Moved, PageOf, Posture, Scan, Subject, TypeScore } from "@/lib/types";
import { Bars, Columns, Lines, Split } from "@/components/charts";
import { PlatformTile } from "@/components/brand";
import { Gauge } from "@/components/gauge";
import { BAND, BANDS, Score, Thing, TypeTag } from "@/components/labels";
import { FilterBar, ListTable, Look, useList, type Sort } from "@/components/lists";
import { Open, Pillars, Wins } from "@/components/score";
import { Start } from "@/components/start";
import { Change } from "@/components/stats";
import { Badge, Button, Empty, LinkButton, Load, Page, Pager, Panel, Segmented, Table, Tabs } from "@/components/ui";

const WINDOWS = [["7d", "7 days"], ["30d", "30 days"], ["90d", "90 days"]];
const Spread = ({ bands, label }: { bands: Partial<Record<(typeof BANDS)[number], number>>; label: string }) => { const all = BANDS.reduce((a, b) => a + (bands[b] ?? 0), 0); return <span role="img" aria-label={`${label}: ${BANDS.map((b) => `${bands[b] ?? 0} ${BAND[b][0].toLowerCase()}`).join(", ")}`} title={BANDS.map((b) => `${bands[b] ?? 0} ${BAND[b][0].toLowerCase()}`).join(", ")} className="flex h-2 w-40 gap-0.5 overflow-hidden rounded-full bg-[var(--track)]">{all > 0 && BANDS.filter((b) => bands[b]).map((b) => <span key={b} style={{ width: `${((bands[b] ?? 0) / all) * 100}%`, background: `var(--band-${b})` }} />)}</span>; };

export default function PosturePage() {
  const [window, setWindow] = useParam("window", "30d"), [tab, setTab] = useParam("tab", "start"), q = useGet<Posture>("/posture/overview", { window }), can = useCan(), list = useConnections().data;
  const scan = useAct(() => api.post<{ new_findings: number; resolved_findings: number }>("/posture/scan", {}), { done: (r) => `Checked. ${int(r?.new_findings ?? 0)} new, ${int(r?.resolved_findings ?? 0)} fixed` });
  if (list && !list.length) return <Start title="Posture" />;
  return (
    <Page wide title="Posture" about={q.data?.computed_at ? `Last checked ${ago(q.data.computed_at)}. The checks also run by themselves after every read.` : "How safe your machine identities are, and what to do first."}
      actions={<><Segmented label="Period" value={window} onChange={setWindow} items={WINDOWS.map(([key, label]) => ({ key, label }))} />{can("export") && <LinkButton href="/reports?new=summary"><Download />Report</LinkButton>}{can("operate") && <Button look="primary" busy={scan.isPending} onClick={() => scan.mutate()}><RefreshCw />Check now</Button>}</>}>
      <Load q={q}>
        {(d) => {
          const first = d.trend.find((t) => t.score !== null)?.score ?? null, by = d.score !== null && first !== null ? d.score - first : null, name = WINDOWS.find((w) => w[0] === window)?.[1] ?? window;
          const line = d.trend.map((t) => ({ date: t.at, score: t.score, open: t.open_findings }));
          return (
            <>
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-[22rem_minmax(0,1fr)]">
                <Panel title="Posture score" className="flex flex-col" body="flex flex-1 flex-col pt-6">
                  <Gauge score={d.score} grade={d.grade} note={by !== null && Math.abs(by) >= 0.1 ? <span className="inline-flex items-center gap-1.5"><Change by={by} digits={1} about={`Compared with ${name} ago`} />in {name}</span> : `No change in ${name}`} />
                  <span className="min-h-6 flex-1" /><Split label="Identities and credentials by score" parts={BANDS.map((b) => ({ key: b, label: BAND[b][0], value: d.bands[b], color: `var(--band-${b})` }))} />
                </Panel>
                <Panel title={`Score over ${name}`} about="Every identity and credential counts the same. Each starts at 100 and loses points for what fails."><Lines label={`Score over ${name}`} data={line} series={[{ key: "score", label: "Score", color: "var(--series-1)" }]} min={60} max={100} height={262} when={dayMonth} band={[80, 100, "Healthy"]} /></Panel>
              </div>
              <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-3">
                <Panel title="What the score is made of"><Pillars items={d.pillars} /></Panel>
                <Panel title="Found and fixed" about={`Per day, ${name}`}><Columns label="Findings found and fixed each day" height={186} data={d.flow} series={[{ key: "found", label: "Found", color: "var(--series-2)" }, { key: "fixed", label: "Fixed", color: "var(--series-1)" }]} when={dayMonth} /></Panel>
                <Panel title="Open findings" actions={<LinkButton size="sm" look="quiet" href="/findings">All</LinkButton>}>
                  <p className="figure text-3xl">{int(d.total_findings)}</p><p className="mt-0.5 text-sm text-ink-2">{int(d.new_last_7d)} new and {int(d.resolved_last_7d)} fixed in 7 days</p><Open counts={d.open} className="mt-5" />
                  <ul className="mt-5 space-y-2.5">{([["Administrators", d.with.privileged, "/identities?privileged=1"], ["Without an owner", d.with.no_owner, "/identities?unowned=1"], ["Not used for 90 days", d.with.inactive_90d, "/identities?idle=90"], ["Expire within 30 days", d.with.expiring_30d, "/credentials?expires=30"]] as const).map(([l, v, to]) => <li key={l}><Link href={to} className="flex justify-between gap-3 hover:underline"><span className="text-ink-2">{l}</span><span className="num font-medium">{int(v)}</span></Link></li>)}</ul>
                </Panel>
              </div>
              <Tabs label="Look closer" value={tab} onChange={setTab} className="mb-4 mt-8" items={[{ key: "start", label: "Where to start" }, { key: "platforms", label: "Platforms" }, { key: "types", label: "Types" }, { key: "standards", label: "Standards" }, { key: "moved", label: "What moved" }, { key: "all", label: "Every score", count: d.subjects }, { key: "runs", label: "Past checks" }]} />
              {tab === "start" && <div className="grid grid-cols-1 gap-4 xl:grid-cols-2"><Panel title="Biggest gains" about="Fixes that raise the score most"><Wins items={d.wins} /></Panel><Weakest /></div>}
              {tab === "platforms" && <Panel body="p-0"><Table label="Score of each connection" head={["Connection", "Score", "Healthy to critical", "Scored", "To fix"]}>{d.connections.map((c) => <tr key={c.connection_id}><td><Thing name={c.name} platform={c.platform} line={<Link href={`/integrations/${c.connection_id}`} className="hover:underline">Open the connection</Link>} /></td><td><Score value={c.score} /></td><td><Spread bands={c.bands} label={c.name} /></td><td className="num text-ink-2">{int(c.subjects)}</td><td className="num text-ink-2">{int(c.failed_checks)}</td></tr>)}</Table></Panel>}
              {tab === "types" && <Types items={d.native_types} />}
              {tab === "standards" && <Panel title="Controls that the checks cover" about="Share of the related checks that pass everywhere. It shows where you stand, it is not a certificate."><Bars label="Standards" max={100} data={d.frameworks.map((f) => ({ key: f.framework, label: f.framework, value: f.percent, text: percent(Math.round(f.percent)), note: `${f.passed} of ${plural(f.evaluated, "check")} pass everywhere`, href: `/checks?framework=${encodeURIComponent(f.framework)}` }))} /></Panel>}
              {tab === "moved" && <div className="grid grid-cols-1 gap-4 xl:grid-cols-2"><Moves title="Went down" items={d.fell} /><Moves title="Went up" items={d.rose} /></div>}
              {tab === "all" && <Every />}
              {tab === "runs" && <Runs />}
            </>
          );
        }}
      </Load>
    </Page>
  );
}
const List = ({ items }: { items: { id: string; name: string; platform: string; type?: string; line: string; end: React.ReactNode }[] }) => <ul className="-mx-2">{items.map((s) => <li key={s.id}><Link href={`/records/${s.id}`} className="flex items-center gap-3 rounded-md px-2 py-2 transition-colors hover:bg-sunken"><PlatformTile name={s.platform} type={s.type} /><span className="min-w-0 flex-1"><span className="block truncate font-medium">{s.name}</span><span className="block truncate text-sm text-ink-2" title={s.line}>{s.line}</span></span><span className="flex shrink-0 items-center gap-3">{s.end}</span></Link></li>)}</ul>;
const why = (s: string) => s.replace(/^\d+ points? lost: /, "").replace(/^./, (x) => x.toUpperCase());
function Weakest() {
  const q = useGet<PageOf<Subject>>("/posture/subjects", { page_size: 8 });
  return <Panel title="Lowest scores" about="One at a time, from the bottom" actions={<LinkButton size="sm" look="quiet" href="/posture?tab=all">All</LinkButton>}><Load q={q}>{(d) => <List items={d.data.map((s) => ({ id: s.id, name: s.display_name, platform: s.platform, line: why(s.why_this_score), end: <Score value={s.score} /> }))} />}</Load></Panel>;
}
function Types({ items }: { items: TypeScore[] }) {
  const [all, setAll] = useState(false), n = useNames();
  return <Panel body="p-0"><Table label="Score of each type" head={["Type", "Platform", "Score", "Healthy to critical", "Scored", "To fix"]}>{(all ? items : items.slice(0, 15)).map((t) => <tr key={t.platform + t.type}><td><TypeTag type={t.type.split("/").pop()} platform={t.platform} /></td><td className="text-ink-2">{n.short(t.platform)}</td><td><Score value={t.score} /></td><td><Spread bands={t.bands} label={t.name} /></td><td className="num text-ink-2">{t.subjects}</td><td className="num text-ink-2">{t.failed_checks || "–"}</td></tr>)}</Table>{items.length > 15 && !all && <div className="border-t p-3 text-center"><Button size="sm" look="quiet" onClick={() => setAll(true)}>Show all {items.length}</Button></div>}</Panel>;
}
const Moves = ({ title, items }: { title: string; items: Moved[] }) => (
  <Panel title={title}>{!items.length ? <Empty title="Nothing" className="py-6">No score moved this way in this period.</Empty> : <List items={items.map((m) => ({ id: m.id, name: m.name, platform: m.platform, line: m.reasons.length ? m.reasons.join(", ") : "Something was fixed", end: <><Change by={m.change} about="In this period" /><Score value={m.score} /></> }))} />}</Panel>
);
const SORTS: Sort[] = [["", "Lowest score", { sort_by: "score", sort_order: "asc" }], ["high", "Highest score", { sort_by: "score", sort_order: "desc" }], ["fell", "Fell most", { sort_by: "change", sort_order: "asc" }], ["fails", "Most to fix", { sort_by: "checks_failed", sort_order: "desc" }], ["name", "Name", { sort_by: "display_name", sort_order: "asc" }]];
function Every() {
  const n = useNames(), f = useFilters().data, list = useList<Subject>("/posture/subjects", { sorts: SORTS, fields: [{ key: "band", label: "Score", options: BANDS.map((b) => [b, `${BAND[b][0]}, ${BAND[b][1].toLowerCase()}`]) }, { key: "kind", param: "subject_type", label: "Kind", options: Object.entries(n.meta?.subject_types ?? {}).filter(([k]) => !["resource", "access_role"].includes(k)).map(([k, v]) => [k, v[1]]) }, { key: "team", param: "owner_team", label: "Owner", options: (f?.owner_teams ?? []).map((t) => [t.type, t.type]) }, { key: "weak", param: "pillar", label: "Loses points in", options: (n.meta?.pillars ?? []).map((p) => [p.code, p.name]) }] });
  return <><FilterBar list={list} placeholder="Name or id" /><ListTable<Subject> list={list} id={(s) => s.id} label="Every score" head={["Identity or credential", "Type", "Score", "30 days", "To fix", "Weakest in", "Owner"]} look={(s) => <Look id={s.id} name={s.display_name} />} empty={{ title: "Nothing scored yet", text: "Scores appear after the first read." }}
    row={(s) => <><td><Thing id={s.id} name={s.display_name} platform={s.platform} type={s.type} line={s.connection_name} /></td><td><TypeTag type={s.type} platform={s.platform} /></td><td><Score value={s.score} /></td><td><Change by={s.change} about="In 30 days" /></td><td className="num text-ink-2">{s.checks_failed ? `${s.checks_failed} of ${s.checks_evaluated}` : "–"}</td><td className="text-ink-2">{s.checks_failed && s.weakest_pillar ? n.pillar(s.weakest_pillar) : "–"}</td><td>{s.owner_team ?? <span className="text-ink-3">Nobody</span>}</td></>} /></>;
}
function Runs() {
  const [page, setPage] = useState(1), q = useGet<PageOf<Scan>>("/posture/scans", { page, page_size: 20 });
  return <Panel body="p-0"><Load q={q}>{(d) => <><Table label="Past checks" head={["When", "Score", "Scored", "Checks", "New", "Fixed", "Open after", "Started by"]}>{d.data.map((s) => <tr key={s.scan_id}><td><span className="whitespace-nowrap">{dateTime(s.started_at)}</span>{s.connections_failed > 0 && <Badge tone="wait" className="ml-2" title="Their last known state was used">{plural(s.connections_failed, "connection")} not up to date</Badge>}{s.status === "failed" && <Badge tone="bad" className="ml-2">Failed</Badge>}</td><td><Score value={s.score} /></td><td className="num text-ink-2">{int(s.subjects_scanned)}</td><td className="num text-ink-2">{int(s.rules_evaluated)}</td><td className="num">{s.new_findings || "–"}</td><td className="num">{s.resolved_findings || "–"}</td><td className="num text-ink-2">{int(s.total_open)}</td><td className="text-ink-2">{s.requested_by === "schedule" ? "By itself" : s.requested_by}</td></tr>)}</Table><Pager at={d.pagination} onChange={setPage} /></>}</Load></Panel>;
}
