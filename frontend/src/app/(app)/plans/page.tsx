"use client";
import { CheckCircle2, LayoutGrid, List, Wrench } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/cn";
import { ago, dayMonth, plural } from "@/lib/format";
import { useCan, useParam } from "@/lib/hooks";
import type { Plan } from "@/lib/types";
import { Board, Card, Column } from "@/components/board";
import { PlatformTile } from "@/components/brand";
import { Score, Status, Thing, usePerson, Who } from "@/components/labels";
import type { SignName } from "@/components/mark";
import { FilterBar, ListTable, useList } from "@/components/lists";
import { Avatar, Empty, LinkButton, Load, Page, Segmented, Tabs, Tip } from "@/components/ui";

type Counts = { by_status: Record<string, number> };
const LANES: [title: string, statuses: string[], sign: SignName][] = [["Drafts", ["draft", "rejected"], "pencil"], ["To approve", ["in_review"], "eyes"], ["To carry out", ["approved", "not_fixed"], "target"], ["Done", ["applied", "verified"], "done"]];
const RISK: Record<string, string> = { low: "Low risk", medium: "Some risk", high: "High risk" };
const late = (p: Plan) => p.due_at && new Date(p.due_at) < new Date() && ["draft", "in_review", "approved", "not_fixed"].includes(p.status);

export default function Plans() {
  const person = usePerson(), can = useCan(), [view, setView] = useParam("view", "board"), list = useList<Plan, Counts>("/plans", { size: view === "board" ? 100 : 25, every: 60_000, fields: [{ key: "status", label: "Status", options: [] }, { key: "mine", label: "Whose", options: [["1", "Written by or assigned to me"]], send: () => ({ mine: true }) }] }), by = list.counts?.by_status ?? {}, n = (s: string[]) => s.reduce((a, k) => a + (by[k] ?? 0), 0), tab = list.params.get("status") ?? "";
  const board = view === "board" && !tab;
  return (
    <Page wide title="Fixes" about="Nothing on your platforms changes by itself. A fix is written, a second person approves it, somebody carries it out, and the next read proves that it worked."
      actions={<><Segmented label="View" value={board ? "board" : "list"} onChange={(v) => { if (tab) list.set({ status: "", view: v === "board" ? "" : v }); else setView(v); }} items={[{ key: "board", label: <span className="flex items-center gap-1.5"><LayoutGrid className="size-4" />Board</span> }, { key: "list", label: <span className="flex items-center gap-1.5"><List className="size-4" />List</span> }]} />{can("write") && <LinkButton look="primary" href="/findings"><Wrench />Choose what to fix</LinkButton>}</>}>
      {!board && <Tabs label="Which fixes" value={tab} onChange={(v) => list.set({ status: v, view: "list" })} items={[{ key: "", label: "All", count: Object.values(by).reduce((a, b) => a + b, 0) }, { key: "in_review", label: "To approve", count: by.in_review }, { key: "approved", label: "To carry out", count: by.approved }, { key: "applied", label: "Being checked", count: by.applied }, { key: "verified", label: "Proved fixed", count: by.verified }, { key: "not_fixed", label: "Still there", count: by.not_fixed }, { key: "draft", label: "Drafts", count: by.draft }]} />}
      <FilterBar list={list} placeholder="Title or identity" />
      {board ? (
        <Load q={list.q}>{(d) => d.data.length === 0 && !list.filtered ? <Empty icon={Wrench} title="No fixes yet" action={<LinkButton href="/findings">Open the findings</LinkButton>}>Choose a finding and make a fix from it. The steps are written for you.</Empty> : (
          <Board>{LANES.map(([title, st, sign]) => { const items = d.data.filter((p) => st.includes(p.status)); return (
            <Column key={title} sign={sign} title={title} count={list.filtered ? items.length : n(st)}>
              {items.slice(0, 20).map((p) => (
                <Card key={p.id} href={`/plans/${p.id}`} title={p.title} top={<><PlatformTile name={p.platform} type={p.type} className="size-7 rounded-[7px]" />{["rejected", "not_fixed", "applied", "verified"].includes(p.status) && <Status value={p.status} />}<span className="ml-auto text-sm text-ink-3">#{p.number}</span></>}
                  line={<span className={cn(p.risk_level === "high" && "text-ink")}>{RISK[p.risk_level]}{p.due_at && !["applied", "verified"].includes(p.status) && <>, due <span className={late(p) ? "text-bad-ink" : ""}>{dayMonth(p.due_at)}</span></>}{p.verified_at && `, ${ago(p.verified_at)}`}</span>}
                  foot={<>{p.status === "verified" ? <span className="flex items-center gap-1.5 text-good-ink"><CheckCircle2 className="size-4" aria-hidden />Proved</span> : <span className="flex items-center gap-2 text-sm"><Score value={p.score_now} />{p.score_after !== null && <><span aria-hidden className="text-ink-3">→</span><span className="num font-medium">{Math.round(p.score_after)}</span></>}</span>}{p.assigned_to ? <Tip text={person(p.assigned_to)}><span tabIndex={0} className="relative z-10"><Avatar name={person(p.assigned_to)} className="size-7" /></span></Tip> : <span className="text-sm text-ink-3">{p.status === "in_review" ? `${p.approvals} of ${plural(p.required_approvals, "approval")}` : "Nobody yet"}</span>}</>} />
              ))}
              {!items.length && <li className="px-2 py-6 text-center text-sm text-ink-3">Nothing here</li>}
            </Column>); })}</Board>)}</Load>
      ) : (
        <ListTable<Plan> list={list} id={(p) => p.id} label="Fixes" head={["Fix", "Status", "For", "Score", { label: "Steps", cut: 1 }, { label: "Carried out by", cut: 3 }, { label: "Due", cut: 2 }]} empty={{ title: "None", text: "Nothing here yet.", icon: Wrench }}
          row={(p) => (
            <>
              <td><Link href={`/plans/${p.id}`} className="block max-w-[19rem] truncate font-medium hover:underline" title={p.title}>{p.title}</Link><p className="text-sm text-ink-2">#{p.number}, {RISK[p.risk_level]?.toLowerCase()}, by {person(p.created_by)}</p></td><td><Status value={p.status} /></td><td><Thing id={p.subject_id} name={p.subject_name} platform={p.platform} type={p.type} line={p.connection_name} slim /></td>
              <td><span className="flex items-center gap-2 whitespace-nowrap"><Score value={p.score_now} />{p.score_after !== null && <><span aria-hidden className="text-ink-3">→</span><span className="num">{Math.round(p.score_after)}</span></>}</span></td><td className="num whitespace-nowrap text-ink-2">{p.steps_done} of {p.steps_total}</td><td><Who value={p.assigned_to} none="Nobody yet" /></td><td className={cn("whitespace-nowrap", late(p) ? "text-bad-ink" : "text-ink-2")}>{p.due_at ? dayMonth(p.due_at) : "–"}</td>
            </>)} />
      )}
    </Page>
  );
}
