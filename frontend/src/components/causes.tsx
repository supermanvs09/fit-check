"use client";
import { LightningIcon } from "@phosphor-icons/react";
import { CalendarClock, ChevronRight, ShieldCheck, UserCheck, Wrench } from "lucide-react";
import { useState } from "react";
import { api, type Query } from "@/lib/api";
import { cn } from "@/lib/cn";
import { ago, date, int, plural } from "@/lib/format";
import { useAct, useGet } from "@/lib/hooks";
import type { Cause, Finding, PageOf } from "@/lib/types";
import { PlatformStack } from "./brand";
import { FindingActDialog, PlanDialog, type FindingAct } from "./finding";
import { Owner, Severity, Status, Thing } from "./labels";
import { PickBar } from "./lists";
import { QuickDialog } from "./quick";
import { Button, Checkbox, LinkButton, Loading, Pager, Problem } from "./ui";

/** As many as may be fixed in one go. */
const MOST = 100;
export type Does = FindingAct | "plan" | "quick";

/** What can be done with the chosen findings: the bar below the list, and the dialogs it opens. */
export function Work({ rows, act, setAct, clear, tab }: { rows: Finding[]; act: Does | ""; setAct: (v: Does | "") => void; clear: () => void; tab: string }) {
  const [guided, setGuided] = useState<string[] | null>(null), ids = rows.map((r) => r.id), quick = rows.some((r) => r.one_click), mine = rows.filter((r) => (guided ?? ids).includes(r.id)), close = () => { setAct(""); setGuided(null); };
  return (
    <>
      <PickBar n={ids.length} clear={clear} label="With the chosen findings">
        {tab ? <Button size="sm" look="primary" onClick={() => setAct("reopen")}>Open again</Button> : <>{quick && <Button size="sm" look="primary" onClick={() => setAct("quick")}><LightningIcon weight="fill" />Fix in one click</Button>}<Button size="sm" look={quick ? "quiet" : "primary"} onClick={() => setAct("plan")}><Wrench />{quick ? "Guided fixes" : "Make fixes"}</Button><Button size="sm" look="quiet" onClick={() => setAct("assign")}><UserCheck />Assign</Button><Button size="sm" look="quiet" onClick={() => setAct("pause")}><CalendarClock />Pause</Button><Button size="sm" look="quiet" onClick={() => setAct("accept")}><ShieldCheck />Accept the risk</Button></>}
      </PickBar>
      {act === "quick" && <QuickDialog ids={ids} onClose={close} onGuided={(v) => { setGuided(v); setAct("plan"); }} />}
      {act === "plan" && <PlanDialog ids={guided ?? ids} subjects={new Set(mine.map((r) => r.subject_id)).size} name={mine[0]?.subject_name} onClose={close} />}
      {act && act !== "plan" && act !== "quick" && <FindingActDialog ids={ids} act={act} onClose={() => { close(); clear(); }} />}
    </>
  );
}

/** What a finding still needs: its fix with the state it is in, or the button that makes one. */
export function Next({ r, tab, onOpen }: { r: Finding; tab: string; onOpen: () => void }) {
  if (r.plan) return <LinkButton size="sm" look="quiet" href={`/plans/${r.plan.id}`} className="-mr-2"><Status value={r.plan.status} /></LinkButton>;
  return <Button size="sm" onClick={onOpen} aria-label={`${tab ? "Open" : `Fix${r.one_click ? " in one click" : ""}`}: ${r.rule_name} on ${r.subject_name}`}>{!tab && r.one_click && <LightningIcon weight="fill" className="text-brand-ink" />}{tab ? "Open" : "Fix"}</Button>;
}

type Pick = { rows: Finding[]; set: (v: Finding[]) => void };
const LINE = "grid items-center gap-x-4 px-5 grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,1fr)_6.5rem_7.5rem_7rem_auto] lg:grid-cols-[minmax(0,1fr)_7rem_9rem_8.5rem_7.5rem]";

/** The findings put together by what is wrong. One tick takes a whole cause, and a cause opens to show where it was found. */
export function Causes({ rows, query, tab, pick, onOpen, onFix }: { rows: Cause[]; query: Query; tab: string; pick?: Pick; onOpen: (id: string) => void; onFix: (rows: Finding[]) => void }) {
  return (
    <div>
      <div aria-hidden className={cn(LINE, "h-10 border-b bg-soft text-sm font-medium text-ink-2 first:rounded-t-[calc(var(--radius-lg)-1px)] max-md:hidden", pick && "pl-13")}><span className="pl-8">What is wrong</span><span>Severity</span><span>Where</span><span>Found on</span><span /></div>
      <ul aria-label="Causes" className="divide-y">{rows.map((c) => <CauseRow key={c.name} c={c} query={query} tab={tab} pick={pick} onOpen={onOpen} onFix={onFix} />)}</ul>
    </div>
  );
}

function CauseRow({ c, query, tab, pick, onOpen, onFix }: { c: Cause; query: Query; tab: string; pick?: Pick; onOpen: (id: string) => void; onFix: (rows: Finding[]) => void }) {
  const [open, setOpen] = useState(false), left = c.n - c.planned, go = Math.min(left, MOST), of = { ...query, sort_by: "risk", sort_order: undefined, cause: c.name }, mine = pick?.rows.filter((r) => r.rule_name === c.name) ?? [];
  // the ones nobody works on yet, the most dangerous first
  const load = (then: (rows: Finding[]) => void) => api.get<PageOf<Finding>>("/posture/findings", { ...of, ...(!tab && { has_plan: false }), page: 1, page_size: MOST }).then((d) => then(d.data)), tick = useAct(load), fix = useAct(load);
  return (
    <li className={cn("transition-colors", open && "bg-soft/60")}>
      <div className={cn(LINE, "relative min-h-17 py-3 hover:bg-soft", pick && "pl-13", mine.length > 0 && "bg-soft")}>
        {pick && <span className="absolute left-5 top-1/2 z-10 flex -translate-y-1/2"><Checkbox hidden disabled={!go || tick.isPending} label={`Select ${c.name}, ${plural(go, "finding")}`} checked={mine.length === 0 ? false : mine.length >= go ? true : "indeterminate"} onChange={(v) => { const rest = pick.rows.filter((r) => r.rule_name !== c.name); if (!v) pick.set(rest); else tick.mutate((got) => pick.set([...rest, ...got])); }} /></span>}
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-w-0 items-center gap-3 text-left after:absolute after:inset-0 max-md:items-start">
          <ChevronRight aria-hidden className={cn("size-5 shrink-0 text-ink-3 transition-transform", open && "rotate-90")} />
          <span className="min-w-0"><span className="block font-medium text-ink md:truncate" title={c.name}>{c.name}</span>{c.fix && <span className="block text-sm text-ink-2 md:truncate" title={c.fix}>{c.fix}</span>}
            <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm md:hidden"><Severity value={c.severity} /><span className="num text-ink-2">{int(c.n)} found</span><PlatformStack names={c.platforms} max={3} /></span></span>
        </button>
        <span className="max-md:hidden"><Severity value={c.severity} /></span>
        <span className="max-md:hidden"><PlatformStack names={c.platforms} /><span className="sr-only">{c.platforms.join(", ")}</span></span>
        <span className="max-md:hidden"><span className="num text-md font-medium">{int(c.n)}</span>{(c.planned > 0 || c.fresh > 0) && <span className="num block text-sm text-ink-2">{c.planned > 0 ? `${int(c.planned)} in work` : `${int(c.fresh)} new`}</span>}</span>
        <span className="relative z-10 justify-self-end">{tab || !pick ? null : go > 0 ? <Button size="sm" busy={fix.isPending} onClick={() => fix.mutate(onFix)} aria-label={`${go === left ? (go === 1 ? "Fix it" : `Fix ${go}`) : `Fix first ${go}`}: ${c.name}`}>{c.quick === go && <LightningIcon weight="fill" className="text-brand-ink" />}{go === left ? (go === 1 ? "Fix it" : `Fix ${go}`) : `Fix first ${go}`}</Button> : <span className="whitespace-nowrap text-sm text-ink-2">All in work</span>}</span>
      </div>
      {open && <Members of={of} c={c} tab={tab} pick={pick} onOpen={onOpen} />}
    </li>
  );
}

/** Where a cause was found: on what, whose it is, since when, and how far its fix is. */
function Members({ of, c, tab, pick, onOpen }: { of: Query; c: Cause; tab: string; pick?: Pick; onOpen: (id: string) => void }) {
  const [page, setPage] = useState(1), q = useGet<PageOf<Finding>>("/posture/findings", { ...of, page, page_size: 10 });
  if (q.error) return <div className="border-t p-5"><Problem error={q.error} retry={() => q.refetch()} /></div>;
  if (!q.data) return <div className="border-t"><Loading rows={Math.min(c.n, 5)} /></div>;
  return (
    <div className="fade-in border-t bg-soft pb-1">
      <ul aria-label={`${c.name}, found on`}>{q.data.data.map((r) => { const on = pick?.rows.some((x) => x.id === r.id); return (
        <li key={r.id} className={cn(LINE, "relative py-2.5 hover:bg-sunken", pick && "pl-13")}>
          {pick && <span className="absolute left-5 top-1/2 flex -translate-y-1/2"><Checkbox hidden label={`Select ${r.subject_name}`} checked={Boolean(on)} onChange={(v) => pick.set(v ? [...pick.rows, r] : pick.rows.filter((x) => x.id !== r.id))} /></span>}
          <button type="button" onClick={() => onOpen(r.id)} className={cn("min-w-0 text-left md:pl-8", r.plan && "max-md:col-span-2")}><Thing name={r.subject_name} platform={r.platform} type={r.type} line={r.detail && r.detail !== c.name ? r.detail : r.connection_name} /></button>
          <span className="max-md:hidden">{r.severity !== c.severity && <Severity value={r.severity} />}</span>
          <span className="min-w-0 max-md:hidden"><Owner team={r.owner_team} /></span>
          <span className="whitespace-nowrap text-sm text-ink-2 max-md:hidden">{tab === "suppressed" ? `Until ${date(r.suppressed_until)}` : ago(r.first_seen)}</span>
          <span className={cn("md:justify-self-end", r.plan && "max-md:col-span-2 max-md:mt-1.5 max-md:pl-9")}><Next r={r} tab={tab} onOpen={() => onOpen(r.id)} /></span>
        </li>); })}</ul>
      <Pager at={q.data.pagination} onChange={setPage} className="mt-1 md:pl-21" />
    </div>
  );
}
