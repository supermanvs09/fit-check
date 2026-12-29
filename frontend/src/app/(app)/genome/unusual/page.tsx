"use client";
import { ArrowLeft, Binoculars, CheckCheck, ChevronRight, Dna, FlaskConical, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/cn";
import { ago, human, int, plural } from "@/lib/format";
import { useCan, useGet, useNames, useParam } from "@/lib/hooks";
import type { Anomaly, Odd, OddCounts, PageOf } from "@/lib/types";
import { ODD_KINDS, OddCards, useDecide } from "@/components/anomaly";
import { PlatformTile } from "@/components/brand";
import { Owner, Score, Severity, SEVS } from "@/components/labels";
import { FilterBar, useList } from "@/components/lists";
import { inWords } from "@/components/odd";
import { Fresh } from "@/components/watch";
import { Badge, Button, Empty, LinkButton, Load, Loading, Note, Page, Pager, Panel } from "@/components/ui";

/** What does not fit, one identity at a time: who it is about on the left, and what exactly on the right. */
export default function Unusual() {
  const [who] = useParam("who"), list = useList<Odd, OddCounts>("/anomalies/identities", { size: 12, fixed: { status: "new" }, tally: (c) => ({ state: { "": c.new, suspicious: c.suspicious, expected: c.expected, trial: c.trial } }), fields: [
    { key: "state", param: "status", label: "Status", first: "To look at", options: [["suspicious", "Suspicious"], ["expected", "Expected"], ["trial", "On trial"]], send: (v) => (v === "trial" ? { mode: "trial", status: undefined } : { status: v }) },
    { key: "about", label: "Who", options: [["app", "Apps and machines"], ["user", "People"]] }, { many: true, key: "kind", label: "Kind", options: ODD_KINDS }, { many: true, key: "severity", label: "Severity", options: SEVS.map((s) => [s, human(s)]) }] });
  const setWho = (id: string) => list.set({ who: id, page: list.params.get("page") ?? "" }), rows = list.rows, on = who || rows[0]?.principal_id, trial = list.params.get("state") === "trial", next = rows.find((r) => r.principal_id !== on && r.waiting > 0);
  return (
    <Page wide title="Unusual behaviour" about="What an identity did that does not fit its genome. Say it was expected, or look into it.">
      <Fresh />
      <FilterBar list={list} placeholder="Identity or action" />
      {trial && <Note icon={FlaskConical} className="mb-4">These identities are on trial: what is normal for them is learned but not proved yet, so nothing here raises an alert or asks for a decision.</Note>}
      <Load q={list.q}>{(d) => {
        if (!d.data.length && !who) return <Panel><Empty icon={ShieldCheck} title={list.filtered ? "Nothing matches" : "Nothing unusual"} action={!list.filtered && <LinkButton href="/genome">See the genomes</LinkButton>}>{list.filtered ? "Try fewer filters." : "Every identity behaves as it did before."}</Empty></Panel>;
        return (
          <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[minmax(17rem,21rem)_minmax(0,1fr)]">
            <Panel className={cn("lg:sticky lg:top-0", who && "max-lg:hidden")} title="Identities" about={`${plural(d.pagination.total_count, "identity", "identities")}, the most serious first`} body="p-0">
              <ul className="border-t lg:max-h-[calc(100dvh-14rem)] lg:overflow-y-auto">{d.data.map((r) => { const is = r.principal_id === on; return (
                <li key={r.principal_id} className="border-b last:border-b-0 last:[&>button]:rounded-b-lg">
                  <button type="button" aria-current={is || undefined} onClick={() => { setWho(r.principal_id); document.getElementById("main")?.scrollTo({ top: 0 }); }} className={cn("flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors", is ? "lg:bg-active" : "hover:bg-soft")}>
                    <PlatformTile name={r.platform} type={r.type} />
                    <span className="min-w-0 flex-1"><span className={cn("block truncate", is ? "font-semibold" : "font-medium")} title={r.name}>{r.name}</span><span className="block truncate text-sm text-ink-2" title={inWords(r.kinds)}>{inWords(r.kinds)}</span><span className="mt-1 flex items-center gap-3 text-sm text-ink-2"><Severity value={r.severity} /><span className="ml-auto shrink-0">{ago(r.last_at)}</span></span></span>
                    <span className="flex shrink-0 items-center gap-1"><Badge tone={r.waiting ? "bad" : "neutral"}><span className="num">{int(r.count)}</span></Badge><ChevronRight aria-hidden className="size-4 text-ink-3 lg:hidden" /></span>
                  </button>
                </li>); })}</ul>
              {!d.data.length && <p className="px-5 pb-5 text-ink-2">No identity is left in this list.</p>}
              <Pager at={d.pagination} onChange={(p) => list.set({ page: p > 1 ? String(p) : "", who: "" })} />
            </Panel>
            {on && <div className={cn("min-w-0", !who && "max-lg:hidden")}><One key={`${on}${trial}`} id={on} row={rows.find((r) => r.principal_id === on)} trial={trial} next={next} go={setWho} /></div>}
          </div>
        );
      }}</Load>
    </Page>
  );
}
/** One identity and everything about it that did not fit. */
function One({ id, row, trial, next, go }: { id: string; row?: Odd; trial: boolean; next?: Odd; go: (id: string) => void }) {
  const n = useNames(), can = useCan()("write"), decide = useDecide(), q = useGet<PageOf<Anomaly>>("/anomalies", { principal_id: id, page_size: 100, mode: trial ? "trial" : undefined }, { keep: false }), items = q.data?.data ?? [], open = items.filter((a) => a.status === "new"), a = items[0], name = row?.name ?? a?.principal_name ?? "One identity", type = row?.type ?? a?.type, platform = row?.platform ?? a?.platform;
  const facts: [string, React.ReactNode][] = row ? [["Owner", <Owner key="o" team={row.owner_team} />], ["Last active", ago(row.last_active_at)], ["Connection", row.connection_name ?? "–"], ["Score", row.score === null ? "–" : <Score key="s" value={row.score} />]] : [];
  return (
    <>
      <button type="button" onClick={() => go("")} className="mb-3 inline-flex items-center gap-1.5 text-ink-2 hover:text-ink lg:hidden"><ArrowLeft className="size-4" />All identities</button>
      <section aria-label={name} className="panel rounded-lg border bg-surface">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4">
          {platform && <PlatformTile name={platform} type={type} className="size-11" />}
          <div className="min-w-0 flex-1 basis-44"><h2 className="truncate text-lg font-semibold" title={name}><Link href={`/genome/${id}`} className="hover:underline">{name}</Link></h2><p className="truncate text-ink-2">{type && `${n.type(type)}, `}{open.length && !trial ? `${plural(open.length, "thing")} to decide` : items.length ? plural(items.length, "thing") + " that did not fit" : ""}</p></div>
          <span className="flex flex-wrap gap-2"><LinkButton size="sm" href={`/genome/${id}`}><Dna />Genome</LinkButton>{can && <LinkButton size="sm" href={`/investigations?new=${id}`}><Binoculars />Investigate</LinkButton>}{can && !trial && open.length > 1 && <Button size="sm" busy={decide.isPending} onClick={() => decide.mutate({ ids: open.map((x) => x.id), action: "expected" })}><CheckCheck />All expected</Button>}</span>
        </div>
        {facts.length > 0 && <dl className="grid grid-cols-2 gap-px rounded-b-lg border-t bg-line sm:grid-cols-4">{facts.map(([k, v]) => <div key={k} className="min-w-0 bg-surface px-5 py-3 last:rounded-br-lg max-sm:nth-3:rounded-bl-lg sm:first:rounded-bl-lg"><dt className="text-sm text-ink-2">{k}</dt><dd className="mt-0.5 truncate">{v}</dd></div>)}</dl>}
      </section>
      <div className="mt-4">{q.data ? <>
        {!open.length && !trial && <Note tone="good" icon={ShieldCheck} className="mb-4" action={next && <Button size="sm" onClick={() => go(next.principal_id)}>Next: {next.name}</Button>}>Everything about this identity is decided.</Note>}
        <OddCards items={items} trial={trial} /></> : <Panel><Loading rows={4} className="p-0" /></Panel>}</div>
    </>
  );
}
