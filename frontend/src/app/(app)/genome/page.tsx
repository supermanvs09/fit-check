"use client";
import { CheckCircleIcon, FingerprintIcon, HourglassIcon, WarningDiamondIcon } from "@phosphor-icons/react";
import { Activity } from "lucide-react";
import Link from "next/link";
import { country, int, plural } from "@/lib/format";
import { useGet, useNames } from "@/lib/hooks";
import type { Anomaly, Behave, PageOf } from "@/lib/types";
import { PlatformTile } from "@/components/brand";
import { DayHours } from "@/components/genome";
import { Status } from "@/components/labels";
import { FilterBar, ListTable, useList } from "@/components/lists";
import { byWho, OddRows } from "@/components/odd";
import { StatRow } from "@/components/stats";
import { Badge, Count, LinkButton, Page, Panel } from "@/components/ui";

type Counts = { total: number; ready: number; learning: number; stale: number; to_review: number };
const state = (r: Behave) => (r.status === "learning" ? <span className="text-ink-2">Day {r.days_seen} of {r.days_needed}</span> : <Status value={r.status} />);
export default function Genomes() {
  const n = useNames(), list = useList<Behave, Counts>("/behaviour", { fields: [{ many: true, key: "status", label: "State", options: [["ready", "Learned"], ["learning", "Still learning"], ["stale", "Quiet lately"]] }, { key: "odd", param: "has_anomalies", label: "Unusual lately", options: [["1", "Yes"], ["0", "No"]], send: (v) => ({ has_anomalies: v === "1" }) }] }), c = list.counts, odds = useGet<PageOf<Anomaly>>("/anomalies", { status: "new", page_size: 50 }), odd = byWho(odds.data?.data ?? []);
  const empty = { title: "Nothing to learn from yet", text: "A genome is learned from the calls a connection sends." };
  return (
    <Page wide title="Genome" about="What is normal for each machine identity: what it does, from where and when. A stolen identity gives itself away by not fitting its genome.">
      <StatRow label="Genomes in numbers" items={[{ key: "r", label: "Unusual, to look at", value: c?.to_review ?? "–", icon: WarningDiamondIcon, note: "Nobody has decided yet", href: "/genome/unusual" }, { key: "i", label: "Watched", value: c?.total ?? "–", icon: FingerprintIcon, note: "Identities with activity", href: "/genome" }, { key: "l", label: "Learned", value: c?.ready ?? "–", icon: CheckCircleIcon, note: "Normal is known", href: "/genome?status=ready" }, { key: "s", label: "Still learning", value: c?.learning ?? "–", icon: HourglassIcon, note: "Takes 14 days", href: "/genome?status=learning" }]} />
      {!list.filtered && !list.params.get("page") && odd.length > 0 && <Panel className="mb-6" title={<span className="flex items-center gap-2.5">Does not fit its genome<Count n={odds.data?.pagination.total_count ?? 0} /></span>} about="Say it was expected and it is learned, or look into it" body="p-0" actions={<LinkButton size="sm" look="quiet" href="/genome/unusual">Everything unusual</LinkButton>}><OddRows groups={odd.slice(0, 4)} action={(id) => <LinkButton size="sm" href={`/genome/${id}`}>Decide</LinkButton>} /></Panel>}
      <FilterBar list={list} placeholder="Identity" />
      <ListTable<Behave> list={list} id={(r) => r.id} label="Genomes" head={["Identity", "Normal day", { label: "Calls a day", cut: 2 }, { label: "Mostly does", cut: 1 }, { label: "Mostly from", cut: 3 }, "Unusual", { label: "State", cut: 4 }]} empty={{ ...empty, icon: Activity }}
        row={(r) => (
          <>
            <td><div className="flex items-center gap-3"><PlatformTile name={r.platform} type={r.type} tip /><div className="min-w-0"><Link href={`/genome/${r.id}`} className="block max-w-56 truncate font-medium hover:underline" title={r.name}>{r.name}</Link><p className="max-w-56 truncate text-sm text-ink-2">{n.type(r.type)}, {r.connection_name}</p></div></div></td>
            <td><DayHours hours={r.by_hour} /></td><td className="num">{int(Math.round(r.daily_mean))}</td>
            <td><span className="block max-w-56 truncate" title={r.top_actions.join(", ")}>{r.top_actions[0] ?? "–"}</span>{r.top_actions.length > 1 && <span className="block text-sm text-ink-2">and {plural(r.top_actions.length - 1, "other action")}</span>}</td>
            <td className="text-ink-2">{r.countries[0] ? country(r.countries[0].name) : "–"}</td>
            <td>{r.anomalies ? <Badge tone="bad">{r.anomalies}</Badge> : <span className="text-ink-3">Nothing</span>}</td><td>{state(r)}</td>
          </>)} />
    </Page>
  );
}
