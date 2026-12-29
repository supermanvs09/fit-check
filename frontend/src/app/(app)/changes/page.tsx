"use client";
import { ClockCounterClockwiseIcon } from "@phosphor-icons/react";
import { X } from "lucide-react";
import { useState } from "react";
import type { Query } from "@/lib/api";
import { cn } from "@/lib/cn";
import { dayMonth, inDays, int, isoDay, plural, time, weekday } from "@/lib/format";
import { useFits, useGet, useParam, useSetParams, zone } from "@/lib/hooks";
import type { ChangeDays, ChangeFull, ChangeSet } from "@/lib/types";
import { ChangeDetail, EFFECT, EFFECTS, SetLine, Sign } from "@/components/changes";
import { spoken, usePerson } from "@/components/labels";
import { FilterBar, useList } from "@/components/lists";
import { Badge, Button, Dialog, Empty, Load, Loading, Page, Pager, Panel, Problem, Segmented, Skeleton } from "@/components/ui";

const CLASS: [string, string][] = [["principal", "Identities"], ["credential", "Credentials"], ["entitlement", "Rights"], ["role_assignment", "Roles given"], ["binding", "Trust and workloads"], ["access_role", "Roles"], ["directory_group", "Groups"], ["resource", "Resources"]];
const KIND: [string, string][] = [["created", "Added"], ["modified", "Changed"], ["deleted", "Removed"]];
/** A day of the calendar as this browser would write it. The day itself has no time zone. */
const at = (d: string) => `${d}T12:00:00`;

export default function Changes() {
  const set = useSetParams(), [days] = useParam("days", "30"), [on] = useParam("on"), [open, setOpen] = useParam("open"), [run] = useParam("run"), person = usePerson(), roomy = useFits("(min-width: 68rem)");
  const span = run ? 3650 : Number(days) || 30, actors = useGet<ChangeDays>("/changes/days", { days: 90, tz: zone }).data?.actors ?? [];
  const list = useList<ChangeSet, never>("/changes/sets", { fixed: { days: span, tz: zone, on: on || undefined }, fields: [
    { many: true, key: "effect", label: "Effect", options: EFFECTS.map((e) => [e, EFFECT[e].name]) }, { many: true, key: "kind", param: "change_type", label: "Kind", options: KIND }, { many: true, key: "class", param: "object_class", label: "What", options: CLASS }, { many: true, key: "by", param: "actor", label: "Made by", options: actors.map((a) => [a.name, person(a.name) || spoken(a.name)]) },
  ] });
  const first = list.rows[0]?.id, chosen = open || (roomy && first ? String(first) : "");
  return (
    <Page wide title="Changes" about="What became different on your platforms, and what it means for access."
      actions={!run && <Segmented label="Time" value={days} onChange={(v) => set({ days: v === "30" ? "" : v, on: "", open: "" })} items={[{ key: "7", label: "7 days" }, { key: "30", label: "30 days" }, { key: "90", label: "90 days" }]} />}>
      {!run && <Lanes days={span} on={on} effect={list.params.get("effect") ?? ""} narrow={{ search: list.params.get("q") ?? undefined, change_type: list.params.get("kind") ?? undefined, object_class: list.params.get("class") ?? undefined, actor: list.params.get("by") ?? undefined, connection_id: list.params.get("connection") ?? undefined }} pick={(v) => set({ ...v, open: "" })} />}
      <FilterBar list={list} placeholder="Name or person" className="mt-5" extra={on && <Badge className="h-9 px-3 text-sm">{weekday(at(on))}<button type="button" aria-label="Show every day" onClick={() => set({ on: "", open: "" })} className="-mr-1 rounded-sm hover:bg-active"><X className="!size-3.5" /></button></Badge>} />
      <Panel body="p-0">
        <Load q={list.q}>
          {(d) => !d.data.length ? <Empty icon={ClockCounterClockwiseIcon} title={list.filtered || on ? "Nothing matches" : "Nothing changed"}>{list.filtered || on ? "Try another day or fewer filters." : `Nothing became different in the last ${plural(span, "day")}. The first read of a platform only takes stock.`}</Empty> : (
            <div className="grid lg:grid-cols-1 min-[68rem]:grid-cols-[minmax(20rem,25rem)_minmax(0,1fr)]">
              <div className="flex min-w-0 flex-col min-[68rem]:border-r">
                <Sets rows={d.data} chosen={chosen} pick={(id) => setOpen(String(id))} />
                <Pager className="mt-auto" at={d.pagination} onChange={(p) => { set({ page: p > 1 ? String(p) : "", open: "" }); document.getElementById("main")?.scrollTo({ top: 0 }); }} />
              </div>
              {roomy && <div className="min-w-0"><div className="sticky top-0 max-h-[calc(100dvh-5rem)] overflow-y-auto p-6" data-scroll>{chosen && <Detail id={chosen} />}</div></div>}
            </div>
          )}
        </Load>
      </Panel>
      {!roomy && open && <Dialog side open onClose={() => setOpen("")} title="Change"><Detail id={open} /></Dialog>}
    </Page>
  );
}
function Detail({ id }: { id: string }) {
  const q = useGet<ChangeFull>(`/changes/sets/${id}`, { tz: zone }, { keep: false });
  if (q.error) return <Problem error={q.error} retry={() => q.refetch()} />;
  return q.data ? <ChangeDetail key={q.data.id} d={q.data} /> : <Loading rows={6} className="p-0" />;
}

/** Which stretch of time a day is in: this week, the one before, or its month. */
function stretch(d: Date, now: Date): string {
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7)), last = new Date(monday); last.setDate(last.getDate() - 7);
  return d >= monday ? "This week" : d >= last ? "Last week" : d.toLocaleDateString("en-GB", { month: "long", ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) });
}
/** The list, newest first. The arrow keys go through it like through a mailbox. */
function Sets({ rows, chosen, pick }: { rows: ChangeSet[]; chosen: string; pick: (id: number) => void }) {
  const now = new Date(), today = isoDay(now), yesterday = inDays(-1), parts = new Map<string, ChangeSet[]>();
  for (const r of rows) { const k = stretch(new Date(r.at), now); parts.set(k, [...(parts.get(k) ?? []), r]); }
  const day = (v: string) => { const k = isoDay(new Date(v)); return k === today ? time(v) : k === yesterday ? "Yesterday" : dayMonth(v); };
  const walk = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const way = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0; if (!way) return;
    const all = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("button[data-set]")], next = all[all.indexOf(document.activeElement as HTMLButtonElement) + way];
    if (next) { e.preventDefault(); next.focus(); pick(Number(next.dataset.set)); }
  };
  return (
    <div onKeyDown={walk}>
      {[...parts].map(([when, items], i) => (
        <section key={when} aria-label={when}>
          <h2 className={cn("border-b bg-soft px-4 py-2 text-sm font-medium text-ink-2", !i && "rounded-tl-[calc(var(--radius-lg)-1px)] max-[67.99rem]:rounded-tr-[calc(var(--radius-lg)-1px)]")}>{when}</h2>
          <ul>{items.map((r) => { const is = String(r.id) === chosen; return (
            <li key={r.id} className="border-b">
              <button type="button" data-set={r.id} aria-current={is || undefined} onClick={() => pick(r.id)} className={cn("relative flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-soft focus-visible:-outline-offset-2", is && "bg-soft min-[68rem]:bg-active min-[68rem]:hover:bg-active")}>
                <SetLine r={r} when={day(r.at)} />
              </button>
            </li>); })}</ul>
        </section>
      ))}
    </div>
  );
}

/** The days side by side, one line for each effect. How big a dot is says how much happened. Pressing one shows that day. */
function Lanes({ days, on, effect, narrow, pick }: { days: number; on: string; effect: string; narrow: Query; pick: (v: Record<string, string>) => void }) {
  const q = useGet<ChangeDays>("/changes/days", { days, tz: zone, ...narrow }), [hover, setHover] = useState(""), d = q.data, fine = days > 45;
  if (q.error) return <Panel><Problem error={q.error} retry={() => q.refetch()} /></Panel>;
  if (!d) return <Panel><div className="space-y-5">{EFFECTS.map((e) => <Skeleton key={e} className="h-5" />)}</div></Panel>;
  const size = (n: number) => (n >= 10 ? 4 : n >= 4 ? 3 : n >= 2 ? 2 : 1) * (fine ? 2 : 3) + (fine ? 4 : 5), every = days > 45 ? 14 : days > 10 ? 5 : 1, look = hover || on, seen = d.days.find((x) => x.date === look);
  const said = seen && EFFECTS.filter((e) => seen[e]).map((e) => `${int(seen[e])} ${EFFECT[e].name.toLowerCase()}`).join(", "), cols = { gridTemplateColumns: `repeat(${d.days.length}, minmax(0, 1fr))` };
  return (
    <Panel body="p-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 px-5 pb-1 pt-4"><h2 className="text-md">{plural(d.counts.total, "change")} in {days} days</h2><p className="text-sm text-ink-2 max-md:hidden" aria-hidden>{seen ? <><b className="font-medium text-ink">{weekday(at(seen.date))}</b>{said ? `: ${said}` : ": nothing"}</> : "Press a dot to see that day"}</p></div>
      <div className="px-2.5 pb-3 pt-1.5 max-md:px-2.5" onPointerLeave={() => setHover("")}>
        {EFFECTS.map((e) => { const E = EFFECT[e], is = effect.split(",").includes(e), off = effect && !is; return (
          <div key={e} className={cn("flex items-center rounded-md transition-opacity", off && "opacity-45 hover:opacity-100 focus-within:opacity-100")}>
            <button type="button" aria-pressed={is} title={E.about} onClick={() => pick({ effect: is ? "" : e })} className={cn("item flex min-w-0 items-center gap-2.5 rounded-md px-2.5 py-2 text-left transition-colors hover:bg-sunken max-md:w-full md:w-52 md:shrink-0", is && "bg-active")}><Sign effect={e} /><span className="min-w-0 flex-1 truncate">{E.name}</span><span className="num font-medium">{int(d.counts[e])}</span></button>
            <div className="relative ml-3 grid min-w-0 flex-1 items-center max-md:hidden" style={cols}>
              <span aria-hidden className="absolute inset-x-0 top-1/2 h-px bg-line" />
              {d.days.map((x) => { const n = x[e], here = look === x.date; return (
                <span key={x.date} onPointerEnter={() => setHover(x.date)} className={cn("relative grid h-10 place-items-center", here && "bg-sunken")}>
                  {n > 0 && <button type="button" aria-label={`${weekday(at(x.date))}: ${n} ${E.name.toLowerCase()}`} aria-pressed={on === x.date && is} onClick={() => pick(on === x.date && is ? { on: "", effect: "" } : { on: x.date, effect: e })} className="group/dot grid size-full place-items-center"><span className={cn("rounded-full ring-2 ring-surface transition-transform group-hover/dot:scale-125", here && "ring-sunken")} style={{ width: size(n), height: size(n), background: E.color }} /></button>}
                </span>); })}
            </div>
          </div>); })}
        <div aria-hidden className="ml-[13.75rem] grid max-md:hidden" style={cols}>{d.days.map((x, i) => <span key={x.date} className="relative h-5">{(d.days.length - 1 - i) % every === 0 && <span className={cn("absolute top-0.5 whitespace-nowrap text-xs", i === d.days.length - 1 ? "right-0" : "left-1/2 -translate-x-1/2", look === x.date ? "font-medium text-ink" : "text-ink-3")}>{i === d.days.length - 1 ? "Today" : dayMonth(at(x.date))}</span>}</span>)}</div>
      </div>
      {on && <div className="border-t px-5 py-2.5 md:hidden"><Button size="sm" onClick={() => pick({ on: "" })}>Every day</Button></div>}
    </Panel>
  );
}
