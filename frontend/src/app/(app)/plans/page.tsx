"use client";
import { HourglassMediumIcon, LightningIcon, NotePencilIcon, StampIcon, WrenchIcon, type Icon } from "@phosphor-icons/react";
import { ArrowRight, Check, LayoutGrid, List, RotateCcw, Wrench } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/cn";
import { ago, dayMonth, int, plural } from "@/lib/format";
import { useCan, useGet, useParam } from "@/lib/hooks";
import type { Query } from "@/lib/api";
import type { PageOf, Plan } from "@/lib/types";
import { Board, Card, Column } from "@/components/board";
import { PlatformTile } from "@/components/brand";
import { PlanStatus, Score, Thing, usePerson, Who } from "@/components/labels";
import { FilterBar, ListTable, useList } from "@/components/lists";
import { Avatar, Empty, LinkButton, Load, Page, Panel, Segmented, Tip } from "@/components/ui";

type Counts = { by_status: Record<string, number> };
const LANES: [title: string, statuses: string[], sign: Icon][] = [["Drafts", ["draft", "rejected"], NotePencilIcon], ["To approve", ["in_review"], StampIcon], ["To carry out", ["approved", "not_fixed"], WrenchIcon], ["Waiting for proof", ["applied"], HourglassMediumIcon]];
const DONE = "verified,undone";
const RISK: Record<string, string> = { low: "Low risk", medium: "Some risk", high: "High risk" };
const late = (p: Plan) => p.due_at && new Date(p.due_at) < new Date() && ["draft", "in_review", "approved", "not_fixed"].includes(p.status);

export default function Plans() {
  const person = usePerson(), can = useCan(), [view, setView] = useParam("view", "board"), list = useList<Plan, Counts>("/plans", { every: 60_000, tally: (c) => ({ status: c.by_status }), fields: [{ many: true, key: "status", label: "Status", options: [["draft", "Drafts"], ["in_review", "To approve"], ["approved", "To carry out"], ["applied", "Waiting for proof"], ["verified", "Proved fixed"], ["not_fixed", "Still there"], ["rejected", "Sent back"], ["undone", "Taken back"]] }, { many: true, key: "risk", param: "risk_level", label: "Risk", options: Object.entries(RISK) }, { key: "way", label: "Way", options: [["one_click", "One click"], ["guided", "Guided"]] }, { key: "late", label: "Due", options: [["1", "Overdue"]], send: () => ({ late: true }) }, { key: "mine", label: "Whose", options: [["1", "Written by or assigned to me"]], send: () => ({ mine: true }) }] }), by = list.counts?.by_status ?? {}, n = (s: string[]) => s.reduce((a, k) => a + (by[k] ?? 0), 0), tab = list.params.get("status") ?? "";
  const board = view === "board" && !tab, narrow: Query = { search: list.params.get("q") ?? undefined, mine: list.params.get("mine") ? true : undefined, late: list.params.get("late") ? true : undefined, risk_level: list.params.get("risk") ?? undefined, way: list.params.get("way") ?? undefined };
  return (
    <Page wide title="Fixes" about="One person writes a fix, a second approves it, and the next read proves that it worked."
      actions={<><Segmented label="View" value={board ? "board" : "list"} onChange={(v) => { if (tab) list.set({ status: "", view: v === "board" ? "" : v }); else setView(v); }} items={[{ key: "board", label: <span className="flex items-center gap-1.5"><LayoutGrid className="size-4" />Board</span> }, { key: "list", label: <span className="flex items-center gap-1.5"><List className="size-4" />List</span> }]} />{can("write") && <LinkButton look="primary" href="/findings"><Wrench />Choose what to fix</LinkButton>}</>}>
      <FilterBar list={list} placeholder="Title or identity" />
      {board ? (
        <Load q={list.q}>{(d) => d.data.length === 0 && !list.filtered ? <Empty icon={Wrench} title="No fixes yet" action={<LinkButton href="/findings">Open the findings</LinkButton>}>Choose a finding and make a fix from it. The steps are written for you.</Empty> : (
          <><Board>{LANES.map((lane) => <Lane key={lane[0]} lane={lane} count={n(lane[1])} filtered={list.filtered} query={narrow} />)}</Board><Done query={narrow} /></>)}</Load>
      ) : (
        <ListTable<Plan> list={list} id={(p) => p.id} label="Fixes" head={["Fix", "Status", "For", "Score", { label: "Steps", cut: 1 }, { label: "Carried out by", cut: 3 }, { label: "Due", cut: 2 }]} empty={{ title: "None", text: "Nothing here yet.", icon: Wrench }}
          row={(p) => (
            <>
              <td><Link href={`/plans/${p.id}`} className="block max-w-[19rem] truncate font-medium hover:underline" title={p.title}>{p.title}</Link><p className="text-sm text-ink-2">#{p.number}, {RISK[p.risk_level]?.toLowerCase()}, by {person(p.created_by)}</p></td><td><PlanStatus p={p} /></td><td><Thing id={p.subject_id} name={p.subject_name} platform={p.platform} type={p.type} line={p.connection_name} slim /></td>
              <td><span className="flex items-center gap-2 whitespace-nowrap"><Score value={p.score_now} />{p.score_after !== null && <><span aria-hidden className="text-ink-3">→</span><span className="num">{Math.round(p.score_after)}</span></>}</span></td><td className="num whitespace-nowrap text-ink-2">{p.steps_done} of {p.steps_total}</td><td><Who value={p.assigned_to} none="Nobody yet" /></td><td className={cn("whitespace-nowrap", late(p) ? "text-bad-ink" : "text-ink-2")}>{p.due_at ? dayMonth(p.due_at) : "–"}</td>
            </>)} />
      )}
    </Page>
  );
}
/** One column of the board. Each asks for its own first cards, so that a long one never hides the others. */
function Lane({ lane: [title, st, sign], count, filtered, query }: { lane: (typeof LANES)[number]; count: number; filtered: boolean; query: Query }) {
  const person = usePerson(), q = useGet<PageOf<Plan>>("/plans", { ...query, status: st.join(","), page_size: 15 }, { every: 60_000 }), items = q.data?.data ?? [], total = q.data?.pagination.total_count ?? 0;
  return (
            <Column sign={sign} title={title} count={filtered ? total : count}>
              {items.map((p) => (
                <Card key={p.id} href={`/plans/${p.id}`} title={p.title} top={<><PlatformTile name={p.platform} type={p.type} className="size-7 rounded-[7px]" />{(["rejected", "not_fixed"].includes(p.status) || (p.way === "one_click" && p.status === "approved")) && <PlanStatus p={p} />}{p.way === "one_click" && <Tip text="Fixed in one click"><span tabIndex={0} className="relative z-10 text-ink-3"><LightningIcon className="size-4.5" aria-label="One click" /></span></Tip>}<span className="ml-auto text-sm text-ink-3">#{p.number}</span></>}
                  line={p.status === "applied" ? <span>{p.next_read ? `Next read ${ago(p.next_read).replace("just now", "any moment")}` : "Until the next read"}</span> : <span className={cn(p.risk_level === "high" && "text-ink")}>{RISK[p.risk_level]}{p.due_at && <>, due <span className={late(p) ? "text-bad-ink" : ""}>{dayMonth(p.due_at)}</span></>}</span>}
                  foot={<><span className="flex items-center gap-2 text-sm">{p.score_now !== null && <Score value={p.score_now} />}{p.score_after !== null && <><span aria-hidden className="text-ink-3">→</span><span className="num font-medium">{Math.round(p.score_after)}</span></>}</span>{p.assigned_to ? <Tip text={person(p.assigned_to)}><span tabIndex={0} className="relative z-10"><Avatar name={person(p.assigned_to)} className="size-7" /></span></Tip> : <span className="text-sm text-ink-3">{p.status === "in_review" ? `${p.approvals} of ${plural(p.required_approvals, "approval")}` : "Nobody yet"}</span>}</>} />
              ))}
              {!items.length && !q.isPending && <li className="px-2 py-6 text-center text-sm text-ink-3">Nothing here</li>}
              {total > items.length && <li><LinkButton size="sm" look="quiet" href={`/plans?view=list&status=${st.join(",")}`}>All {int(total)}{q.data?.pagination.more && " or more"}</LinkButton></li>}
            </Column>
  );
}

/** The last few that are finished. They are proof, not work, so they stand below the board as a plain list. */
function Done({ query }: { query: Query }) {
  const person = usePerson(), q = useGet<PageOf<Plan>>("/plans", { ...query, status: DONE, page_size: 5 }), items = q.data?.data ?? [];
  if (!items.length) return null;
  return (
    <Panel title="Done" about="A read of the platform proved these" className="mt-5" body="p-0" actions={q.data!.pagination.total_count > items.length && <LinkButton size="sm" look="quiet" href={`/plans?view=list&status=${DONE}`}>See all {int(q.data!.pagination.total_count)}</LinkButton>}>
      <ul className="divide-y border-t">{items.map((p) => { const back = p.status === "undone"; return (
        <li key={p.id} className="relative flex items-center gap-3.5 px-5 py-3 transition-colors hover:bg-soft">
          <span aria-hidden className={cn("grid size-6 shrink-0 place-items-center rounded-full", back ? "bg-sunken text-ink-2" : "bg-good-soft text-good-ink")}>{back ? <RotateCcw className="size-3.5" /> : <Check className="size-3.5" strokeWidth={2.5} />}</span>
          <span className="min-w-0 flex-1"><Link href={`/plans/${p.id}`} className="block truncate font-medium after:absolute after:inset-0" title={p.title}>{p.title}</Link><span className="block truncate text-sm text-ink-2">{back ? "Taken back" : `Proved ${ago(p.verified_at)}`}{p.applied_by && `, carried out by ${person(p.applied_by)}`}</span></span>
          {!back && p.score_now !== null && p.score_after !== null && <span className="num flex shrink-0 items-center gap-1.5 text-sm text-ink-2 max-sm:hidden"><span className="sr-only">Score</span>{Math.round(p.score_now)}<ArrowRight aria-label="to" className="size-3.5 text-ink-3" /><span className="font-medium text-ink">{Math.round(p.score_after)}</span></span>}
          <PlatformTile name={p.platform} type={p.type} className="size-7 rounded-[7px] max-sm:hidden" />
        </li>); })}</ul>
    </Panel>
  );
}
