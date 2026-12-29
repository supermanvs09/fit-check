"use client";
import { ClockCounterClockwiseIcon } from "@phosphor-icons/react";
import { cn } from "@/lib/cn";
import { dayMonth, inDays, isoDay, plural, time } from "@/lib/format";
import { useFits, useGet, useParam, useSetParams, zone } from "@/lib/hooks";
import type { ChangeDays, ChangeFull, ChangeSet } from "@/lib/types";
import { ChangeDetail, EFFECT, EFFECTS, SetLine } from "@/components/changes";
import { spoken, usePerson } from "@/components/labels";
import { FilterBar, useList } from "@/components/lists";
import { Dialog, Empty, Load, Loading, Page, Pager, Panel, Problem, Segmented } from "@/components/ui";

const CLASS: [string, string][] = [["principal", "Identities"], ["credential", "Credentials"], ["entitlement", "Rights"], ["role_assignment", "Roles given"], ["binding", "Trust and workloads"], ["access_role", "Roles"], ["directory_group", "Groups"], ["resource", "Resources"]];
const KIND: [string, string][] = [["created", "Added"], ["modified", "Changed"], ["deleted", "Removed"]];

export default function Changes() {
  const set = useSetParams(), [days] = useParam("days", "30"), [open, setOpen] = useParam("open"), [run] = useParam("run"), person = usePerson(), roomy = useFits("(min-width: 68rem)");
  const span = run ? 3650 : Number(days) || 30, of90 = useGet<ChangeDays>("/changes/days", { days: 90, tz: zone }).data, now = useGet<ChangeDays>(run ? null : "/changes/days", { days: span, tz: zone }).data?.counts, actors = of90?.actors ?? [];
  const list = useList<ChangeSet, never>("/changes/sets", { fixed: { days: span, tz: zone }, fields: [
    { many: true, key: "effect", label: "Effect", options: EFFECTS.map((e) => [e, EFFECT[e].name, now?.[e]]) }, { many: true, key: "kind", param: "change_type", label: "Kind", options: KIND }, { many: true, key: "class", param: "object_class", label: "What", options: CLASS }, { many: true, key: "by", param: "actor", label: "Made by", options: actors.map((a) => [a.name, person(a.name) || spoken(a.name)]) },
  ] });
  const first = list.rows[0]?.id, chosen = open || (roomy && first ? String(first) : "");
  return (
    <Page wide title="Changes" about="What became different on your platforms, and what it means for access."
      actions={!run && <Segmented label="Time" value={days} onChange={(v) => set({ days: v === "30" ? "" : v, open: "" })} items={[{ key: "7", label: "7 days" }, { key: "30", label: "30 days" }, { key: "90", label: "90 days" }]} />}>
      <FilterBar list={list} placeholder="Name or person" />
      <Panel body="p-0">
        <Load q={list.q}>
          {(d) => !d.data.length ? <Empty icon={ClockCounterClockwiseIcon} title={list.filtered ? "Nothing matches" : "Nothing changed"}>{list.filtered ? "Try fewer filters or a longer time." : `Nothing became different in the last ${plural(span, "day")}. The first read of a platform only takes stock.`}</Empty> : (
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
