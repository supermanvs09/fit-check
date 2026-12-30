"use client";
import { RefreshCw } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";
import { ago, dayMonth, human, int } from "@/lib/format";
import { useAct, useCan, useConnections, useGet, useParam } from "@/lib/hooks";
import type { Moved, PageOf, Posture, RuleRow, Subject } from "@/lib/types";
import { Lines, Split, Wheel } from "@/components/charts";
import { PlatformTile } from "@/components/brand";
import { Gauge } from "@/components/gauge";
import { BAND, BANDS, Score, SEVS } from "@/components/labels";
import { Areas, Wins } from "@/components/score";
import { Start } from "@/components/start";
import { Change } from "@/components/stats";
import { Button, Empty, LinkButton, Load, Page, Panel, Segmented } from "@/components/ui";

const WINDOWS = [["7d", "7 days"], ["30d", "30 days"], ["90d", "90 days"]];

/** Day by day, together with all days before it. */
const sum = (flow: Posture["flow"]) => { let found = 0, fixed = 0; return flow.map((x) => ({ date: x.date, found: (found += x.found), fixed: (fixed += x.fixed) })); };
export default function PosturePage() {
  const [window, setWindow] = useParam("window", "30d"), q = useGet<Posture>("/posture/overview", { window }), can = useCan(), list = useConnections().data;
  const scan = useAct(() => api.post<{ new_findings: number; resolved_findings: number }>("/posture/scan", {}), { done: (r) => `Assessed. ${int(r?.new_findings ?? 0)} new, ${int(r?.resolved_findings ?? 0)} fixed` });
  if (list && !list.length) return <Start title="Posture" />;
  return (
    <Page wide title="Posture" about={q.data?.computed_at ? `Last assessed ${ago(q.data.computed_at)}. It also happens by itself after every read.` : "How safe your machine identities are, and what to do first."}
      actions={<><Segmented label="Period" value={window} onChange={setWindow} items={WINDOWS.map(([key, label]) => ({ key, label }))} />{can("operate") && <Button look="primary" busy={scan.isPending} onClick={() => scan.mutate()}><RefreshCw />Assess now</Button>}</>}>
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
                <Panel title={`Score over ${name}`} about="Every identity and credential counts the same. Each starts at 100 and loses points for what is not in order." actions={<LinkButton size="sm" look="quiet" href="/posture/assessments">All assessments</LinkButton>}><Lines label={`Score over ${name}`} data={line} series={[{ key: "score", label: "Score", color: "var(--series-1)" }]} min={line.some((x) => x.score !== null && x.score < 70) ? 0 : 70} max={100} height={262} when={dayMonth} band={[80, 100, "Healthy"]} /></Panel>
              </div>
              <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_25rem]">
                <Panel title="What the score is made of" about="Every area with its score and its open findings" actions={<LinkButton size="sm" look="quiet" href="/guardrails">Guardrails</LinkButton>}><Areas items={d.pillars} open={d.areas} /></Panel>
                <Panel title="Open findings" about={`${int(d.new_last_7d)} new and ${int(d.resolved_last_7d)} fixed in 7 days`} actions={<LinkButton size="sm" look="quiet" href="/findings">All</LinkButton>}>
                  <Wheel label="Open findings by severity" unit="open" parts={SEVS.map((s) => ({ key: s, label: human(s), value: d.open[s], color: `var(--sev-${s})`, href: `/findings?severity=${s}` }))} />
                  <ul className="mt-5 border-t pt-3">{([["Administrators", d.with.privileged, "/identities?privileged=1"], ["Without an owner", d.with.no_owner, "/identities?unowned=1"], ["Not used for 90 days", d.with.inactive_90d, "/identities?idle=90"], ["Expire within 30 days", d.with.expiring_30d, "/credentials?expires=30"]] as const).map(([l, v, to]) => <li key={l}><Link href={to} className="pick -mx-2 flex justify-between gap-3 rounded-md px-2 py-1.5"><span className="text-ink-2">{l}</span><span className="num font-semibold">{int(v)}</span></Link></li>)}</ul>
                </Panel>
              </div>
              <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-2">
                <Panel title="Found and fixed" about={`Added up over ${name}. Fixed should stay above found.`}><Lines label="Findings found and fixed, added up" height={252} data={sum(d.flow)} series={[{ key: "found", label: "Found", color: "var(--series-2)" }, { key: "fixed", label: "Fixed", color: "var(--series-1)" }]} when={dayMonth} /></Panel>
                <Panel title="Biggest gains" about="Fixes that raise the score most"><Wins items={d.wins.slice(0, 5)} /></Panel>
                <Weakest /><Missed />
              </div>
              <div className="mt-4"><Moves fell={d.fell} rose={d.rose} name={name} /></div>
            </>
          );
        }}
      </Load>
    </Page>
  );
}
const List = ({ items }: { items: { id: string; name: string; platform: string; type?: string; line: string; end: React.ReactNode }[] }) => <ul className="-mx-2">{items.map((s) => <li key={s.id}><Link href={`/records/${s.id}`} className="item flex items-center gap-3 rounded-md px-2 py-2 transition-colors hover:bg-sunken"><PlatformTile name={s.platform} type={s.type} /><span className="min-w-0 flex-1"><span className="block truncate font-medium">{s.name}</span><span className="block truncate text-sm text-ink-2" title={s.line}>{s.line}</span></span><span className="flex shrink-0 items-center gap-3">{s.end}</span></Link></li>)}</ul>;
const why = (s: string) => s.replace(/^\d+ points? lost: /, "").replace(/^./, (x) => x.toUpperCase());
/** What is not met by the most identities. One decision here fixes many findings. */
function Missed() {
  const q = useGet<PageOf<RuleRow>>("/posture/checks", { state: "failing", sort_by: "failed", page_size: 6 });
  return <Panel title="Guardrails missed most" about="One change here often fixes many findings" actions={<LinkButton size="sm" look="quiet" href="/guardrails?state=failing">All</LinkButton>}><Load q={q}>{(d) => !d.data.length ? <Empty title="All met" className="py-6">Every guardrail of your platforms is met.</Empty> : <ul className="-mx-2">{d.data.map((r) => <li key={r.rule_id}><Link href={`/guardrails/${r.rule_id}`} className="item flex items-center gap-3 rounded-md px-2 py-2 transition-colors hover:bg-sunken"><PlatformTile name={r.platform} /><span className="min-w-0 flex-1"><span className="block truncate font-medium" title={r.check_title}>{r.check_title}</span><span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-[var(--track)]" aria-hidden><span className="block h-full rounded-full bg-[var(--progress)]" style={{ width: `${Math.max(3, (r.failed / Math.max(1, r.evaluated)) * 100)}%` }} /></span></span><span className="num w-20 shrink-0 text-right text-sm text-ink-2">{int(r.failed)} of {int(r.evaluated)}</span></Link></li>)}</ul>}</Load></Panel>;
}
function Weakest() {
  const q = useGet<PageOf<Subject>>("/posture/subjects", { page_size: 6 });
  return <Panel title="Lowest scores" about="Look at these first" actions={<LinkButton size="sm" look="quiet" href="/posture/scores">All</LinkButton>}><Load q={q}>{(d) => <List items={d.data.map((s) => ({ id: s.id, name: s.display_name, platform: s.platform, line: why(s.why_this_score), end: <Score value={s.score} /> }))} />}</Load></Panel>;
}
function Moves({ fell, rose, name }: { fell: Moved[]; rose: Moved[]; name: string }) {
  const [up, setUp] = useState(""), items = up ? rose : fell;
  return (
    <Panel id="moved" title="Scores that moved" about={`In ${name}`} actions={<Segmented label="Direction" value={up} onChange={setUp} items={[{ key: "", label: "Went down" }, { key: "up", label: "Went up" }]} />}>
      {!items.length ? <Empty title="Nothing" className="py-6">No score moved this way in this period.</Empty> : <List items={items.slice(0, 5).map((m) => ({ id: m.id, name: m.name, platform: m.platform, line: m.reasons.length ? m.reasons.join(", ") : up ? "Something was fixed" : "A finding came back", end: <><Change by={m.change} about="In this period" /><Score value={m.score} /></> }))} />}
    </Panel>
  );
}
