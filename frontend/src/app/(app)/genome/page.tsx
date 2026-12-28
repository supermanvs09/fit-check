"use client";
import { CheckCircleIcon, FingerprintIcon, HourglassIcon, WarningDiamondIcon } from "@phosphor-icons/react";
import { Activity, LayoutGrid, List } from "lucide-react";
import Link from "next/link";
import { country, int, plural } from "@/lib/format";
import { useGet, useNames, useParam } from "@/lib/hooks";
import type { Anomaly, Behave, PageOf } from "@/lib/types";
import { PlatformTile } from "@/components/brand";
import { Radar } from "@/components/charts";
import { span, spokes } from "@/components/genome";
import { Status } from "@/components/labels";
import { FilterBar, ListTable, useList } from "@/components/lists";
import { byWho, OddRows } from "@/components/odd";
import { StatRow } from "@/components/stats";
import { Badge, Count, LinkButton, Page, Panel, Segmented } from "@/components/ui";

type Counts = { total: number; ready: number; learning: number; stale: number; to_review: number };
const state = (r: Behave) => (r.status === "learning" ? <span className="text-ink-2">Day {r.days_seen} of {r.days_needed}</span> : <Status value={r.status} />);
const shape = (r: Behave) => spokes({ ...r, day: r.by_hour, mean: r.daily_mean, spread: r.daily_stddev });
const hours = (r: Behave) => (r.by_hour?.some(Boolean) ? span(r.by_hour).replace(/^./, (c) => c.toUpperCase()) : "Not known yet");
/** One identity as a card: how steady it is in each trait, and in words when it works, how much and what it does. */
function Portrait({ r }: { r: Behave }) {
  const n = useNames(), facts: [string, string][] = [["Works", hours(r)], ["Calls a day", int(Math.round(r.daily_mean))], ["Mostly does", r.top_actions[0] ?? "–"]];
  return (
    <Link href={`/genome/${r.id}`} className="lift group flex h-full flex-col rounded-lg border bg-surface">
      <span className="flex items-start gap-3 px-5 pt-5"><PlatformTile name={r.platform} type={r.type} /><span className="min-w-0 flex-1"><span className="block truncate font-medium group-hover:underline" title={r.name}>{r.name}</span><span className="block truncate text-sm text-ink-2">{n.type(r.type)}, {r.connection_name}</span></span>{r.anomalies ? <Badge tone="bad">{int(r.anomalies)} unusual</Badge> : r.status === "ready" ? null : <span className="shrink-0 text-sm">{state(r)}</span>}</span>
      <span className="block px-3 pb-4 pt-5"><Radar spokes={shape(r)} label={`How steady ${r.name} is`} /></span>
      <dl className="mt-auto space-y-2 border-t px-5 py-4 text-sm">{facts.map(([k, v]) => <div key={k} className="flex justify-between gap-4"><dt className="shrink-0 text-ink-2">{k}</dt><dd className="num truncate" title={v}>{v}</dd></div>)}</dl>
    </Link>
  );
}
export default function Genomes() {
  const [view, setView] = useParam("view", "cards"), cards = view !== "list", n = useNames(), list = useList<Behave, Counts>("/behaviour", { size: cards ? 24 : 25, fields: [{ many: true, key: "status", label: "State", options: [["ready", "Learned"], ["learning", "Still learning"], ["stale", "Quiet lately"]] }, { key: "odd", param: "has_anomalies", label: "Unusual lately", options: [["1", "Yes"], ["0", "No"]], send: (v) => ({ has_anomalies: v === "1" }) }] }), c = list.counts, odds = useGet<PageOf<Anomaly>>("/anomalies", { status: "new", page_size: 50 }), odd = byWho(odds.data?.data ?? []);
  const empty = { title: "Nothing to learn from yet", text: "A genome is learned from the calls a connection sends." };
  return (
    <Page wide title="Genome" actions={<Segmented label="View" value={cards ? "cards" : "list"} onChange={setView} items={[{ key: "cards", label: <span className="flex items-center gap-1.5"><LayoutGrid className="size-4" />Cards</span> }, { key: "list", label: <span className="flex items-center gap-1.5"><List className="size-4" />List</span> }]} />} about="What is normal for each machine identity: what it does, from where and when. A stolen identity gives itself away by not fitting its genome.">
      <StatRow label="Genomes in numbers" items={[{ key: "r", label: "Unusual, to look at", value: c?.to_review ?? "–", icon: WarningDiamondIcon, note: "Nobody has decided yet", href: "/genome/unusual" }, { key: "i", label: "Watched", value: c?.total ?? "–", icon: FingerprintIcon, note: "Identities with activity", href: "/genome" }, { key: "l", label: "Learned", value: c?.ready ?? "–", icon: CheckCircleIcon, note: "Normal is known", href: "/genome?status=ready" }, { key: "s", label: "Still learning", value: c?.learning ?? "–", icon: HourglassIcon, note: "Takes 14 days", href: "/genome?status=learning" }]} />
      {!list.filtered && !list.params.get("page") && odd.length > 0 && <Panel className="mb-6" title={<span className="flex items-center gap-2.5">Does not fit its genome<Count n={odds.data?.pagination.total_count ?? 0} /></span>} about="Say it was expected and it is learned, or look into it" body="p-0" actions={<LinkButton size="sm" look="quiet" href="/genome/unusual">See all</LinkButton>}><OddRows groups={odd.slice(0, 4)} action={(id) => <LinkButton size="sm" href={`/genome/${id}`}>Decide</LinkButton>} /></Panel>}
      <FilterBar list={list} placeholder="Identity" />
      {cards && <p className="-mt-1 mb-4 text-sm text-ink-2">Each shape shows how steady an identity is. The further out, the more often it is the same. An orange dot is where something did not fit.</p>}
      <ListTable<Behave> card={cards ? (r) => <Portrait r={r} /> : undefined} list={list} id={(r) => r.id} label="Genomes" head={["Identity", { label: "Works", cut: 2 }, { label: "Calls a day", cut: 2 }, { label: "Mostly does", cut: 1 }, { label: "Mostly from", cut: 3 }, "Unusual", { label: "State", cut: 4 }]} empty={{ ...empty, icon: Activity }}
        row={(r) => (
          <>
            <td><div className="flex items-center gap-3"><PlatformTile name={r.platform} type={r.type} tip /><div className="min-w-0"><Link href={`/genome/${r.id}`} className="block max-w-56 truncate font-medium hover:underline" title={r.name}>{r.name}</Link><p className="max-w-56 truncate text-sm text-ink-2">{n.type(r.type)}, {r.connection_name}</p></div></div></td>
            <td className="whitespace-nowrap">{hours(r)}</td><td className="num">{int(Math.round(r.daily_mean))}</td>
            <td><span className="block max-w-56 truncate" title={r.top_actions.join(", ")}>{r.top_actions[0] ?? "–"}</span>{r.top_actions.length > 1 && <span className="block text-sm text-ink-2">and {plural(r.top_actions.length - 1, "other action")}</span>}</td>
            <td className="text-ink-2">{r.countries[0] ? country(r.countries[0].name) : "–"}</td>
            <td>{r.anomalies ? <Badge tone="bad">{r.anomalies}</Badge> : <span className="text-ink-3">Nothing</span>}</td><td>{state(r)}</td>
          </>)} />
    </Page>
  );
}
