"use client";
import { CheckCircleIcon, FingerprintIcon, HourglassIcon, WarningDiamondIcon } from "@phosphor-icons/react";
import { Activity, ShieldCheck } from "lucide-react";
import { int, percent } from "@/lib/format";
import { useParam } from "@/lib/hooks";
import type { Anomaly, Behave } from "@/lib/types";
import { AnomalyList } from "@/components/anomaly";
import { SEVS, Status, TypeTag } from "@/components/labels";
import { FilterBar, ListTable, useList } from "@/components/lists";
import { StatRow } from "@/components/stats";
import { Empty, LinkButton, Load, Page, Pager, Panel, Segmented } from "@/components/ui";
import { PlatformTile } from "@/components/brand";
import Link from "next/link";
import { cn } from "@/lib/cn";
import { human } from "@/lib/format";

/** 24 hours in small bars: when it usually works. */
const Hours = ({ v }: { v: number[] | null }) => { const top = Math.max(1, ...(v ?? [])); return <span role="img" aria-label="Calls by hour of the day" title="By hour of the day" className="flex h-7 w-32 items-end gap-px">{Array.from({ length: 24 }, (_, h) => v?.[h] ?? 0).map((n, h) => <span key={h} className={cn("min-w-0 flex-1 rounded-[1px]", !n && "bg-[var(--track)]")} style={{ height: `${n ? Math.max(12, (n / top) * 100) : 8}%`, background: n ? "var(--series-1)" : undefined }} />)}</span>; };
type Counts = { total: number; ready: number; learning: number; stale: number; to_review: number };
export default function Behaviour() {
  const [tab, setTab] = useParam("view", "odd"), list = useList<Behave, Counts>("/behaviour", { fields: [{ many: true, key: "status", label: "State", options: [["ready", "Learned"], ["learning", "Still learning"], ["stale", "Quiet lately"]] }, { key: "odd", param: "has_anomalies", label: "Unusual lately", options: [["1", "Yes"], ["0", "No"]], send: (v) => ({ has_anomalies: v === "1" }) }] }), c = list.counts;
  const view = <Segmented label="Unusual or everything" value={tab} onChange={(v) => { list.set({ q: "", status: "", odd: "", view: v === "odd" ? "" : v }); if (v === "odd") setTab(v); }} items={[{ key: "odd", label: "Unusual" }, { key: "all", label: "Habits" }]} />;
  return (
    <Page wide title="Behaviour" about="Every machine identity has habits: what it does, from where and when. What does not fit is shown here until somebody says it is fine.">
      <StatRow label="Behaviour in numbers" items={[{ key: "r", label: "To look at", value: c?.to_review ?? "–", icon: WarningDiamondIcon, note: "Nobody has decided yet", href: "/behaviour" }, { key: "i", label: "Watched", value: c?.total ?? "–", icon: FingerprintIcon, note: "Identities with activity", href: "/behaviour?view=all" }, { key: "l", label: "Learned", value: c?.ready ?? "–", icon: CheckCircleIcon, note: "Habits are known", href: "/behaviour?view=all&status=ready" }, { key: "s", label: "Still learning", value: c?.learning ?? "–", icon: HourglassIcon, note: "Takes 14 days", href: "/behaviour?view=all&status=learning" }]} />
      {tab === "odd" ? <Odd view={view} /> : (
        <>
          <FilterBar list={list} placeholder="Identity" extra={view} />
          <ListTable<Behave> list={list} id={(r) => r.id} label="Habits" head={["Identity", { label: "Type", cut: 4 }, { label: "State", cut: 3 }, "Calls a day", { label: "Fail", cut: 1 }, "When it works", { label: "Mostly does", cut: 2 }, "Unusual"]} empty={{ title: "Nothing to learn from yet", text: "Habits are learned from the calls a connection sends.", icon: Activity }}
            row={(r) => (
              <>
                <td><div className="flex items-center gap-3"><PlatformTile name={r.platform} type={r.type} tip /><div className="min-w-0"><Link href={`/behaviour/${r.id}`} className="block max-w-52 truncate font-medium hover:underline">{r.name}</Link><p className="truncate text-sm text-ink-2">{r.connection_name}</p></div></div></td><td><TypeTag type={r.type} platform={r.platform} /></td>
                <td>{r.status === "learning" ? <span className="text-ink-2">{r.days_seen} of {r.days_needed} days</span> : <Status value={r.status} />}</td><td className="num">{int(Math.round(r.daily_mean))}</td><td className="num text-ink-2">{percent(Math.round(r.error_rate * 1000) / 10)}</td><td><Hours v={r.by_hour} /></td>
                <td className="text-ink-2"><span className="block max-w-56 truncate" title={r.top_actions.join(", ")}>{r.top_actions[0] ?? "–"}</span></td><td>{r.anomalies ? <Link href={`/behaviour/${r.id}`} className="num font-medium text-bad-ink hover:underline">{r.anomalies}</Link> : <span className="text-ink-3">–</span>}</td>
              </>)} />
        </>
      )}
    </Page>
  );
}
const KIND: [string, string][] = [["new_action", "New action"], ["new_network", "New network"], ["new_country", "New country"], ["unusual_hour", "Unusual hour"], ["volume", "Far more than usual"], ["new_resource", "New resource"]];
function Odd({ view }: { view: React.ReactNode }) {
  const list = useList<Anomaly, { new: number; suspicious: number; expected: number }>("/anomalies", { fixed: { status: "new" }, tally: (c) => ({ state: { "": c.new, suspicious: c.suspicious, expected: c.expected } }), fields: [{ key: "state", param: "status", label: "Status", first: "To look at", options: [["suspicious", "Suspicious"], ["expected", "Expected"]] }, { many: true, key: "kind", label: "Kind", options: KIND }, { many: true, key: "severity", label: "Severity", options: SEVS.map((s) => [s, human(s)]) }] });
  return <><FilterBar list={list} placeholder="Identity or action" extra={view} /><Panel><Load q={list.q}>{(d) => d.data.length === 0 ? <Empty icon={ShieldCheck} title={list.filtered ? "Nothing matches" : "Nothing unusual"} action={!list.filtered && <LinkButton href="/behaviour?view=all">See the habits</LinkButton>}>{list.filtered ? "Try fewer filters." : "Everything behaves as it did before."}</Empty> : <><AnomalyList items={d.data} who /><Pager at={d.pagination} onChange={(p) => list.set({ page: p > 1 ? String(p) : "" })} className="-mx-5 -mb-5 mt-4" /></>}</Load></Panel></>;
}
