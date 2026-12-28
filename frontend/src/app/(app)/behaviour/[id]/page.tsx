"use client";
import { ChartLineUpIcon, PulseIcon, WarningDiamondIcon, XCircleIcon } from "@phosphor-icons/react";
import { Binoculars, ScrollText } from "lucide-react";
import { useParams } from "next/navigation";
import { country, date, dayMonth, int, percent, plural } from "@/lib/format";
import { useCan, useGet } from "@/lib/hooks";
import type { BehaveFull, Part } from "@/lib/types";
import { AnomalyList } from "@/components/anomaly";
import { Bars, Columns, WeekHours } from "@/components/charts";
import { PlatformTile } from "@/components/brand";
import { Status, TypeTag } from "@/components/labels";
import { Stats } from "@/components/stats";
import { Empty, LinkButton, Load, Page, Panel } from "@/components/ui";

const list = (v: Part[], name = (s: string) => s) => v.slice(0, 8).map((p) => ({ key: p.name, label: <span title={p.name}>{name(p.name)}</span>, value: p.share * 100, text: percent(Math.round(p.share * 1000) / 10) }));
export default function BehaviourPage() {
  const { id } = useParams<{ id: string }>(), q = useGet<BehaveFull>(`/behaviour/${id}`, undefined, { keep: false }), can = useCan();
  return (
    <Load q={q} page>
      {(b) => {
        const open = b.anomalies.filter((a) => a.status === "new");
        return (
          <Page wide back={{ href: "/behaviour?view=all", label: "Behaviour" }} face={<PlatformTile name={b.platform} type={b.type} className="size-12" />} title={b.name} about={<span className="flex flex-wrap items-center gap-2"><TypeTag type={b.type} platform={b.platform} /><Status value={b.status} /><span>Learned from {date(b.learned_from)} to {date(b.learned_to)}</span></span>}
            actions={<><LinkButton href={`/activity?identity=${b.id}`}><ScrollText />All calls</LinkButton><LinkButton href={`/records/${b.id}`}>Open the identity</LinkButton>{can("write") && <LinkButton look="primary" href={`/investigations?new=${b.id}`}><Binoculars />Investigate</LinkButton>}</>}>
            <Stats label="Habits in numbers" items={[{ key: "d", label: "Calls a day", icon: PulseIcon, value: int(Math.round(b.daily_mean)), note: `Give or take ${int(Math.round(b.daily_stddev))}` }, { key: "e", label: "Fail", icon: XCircleIcon, value: percent(Math.round(b.error_rate * 1000) / 10), note: "Of all calls" }, { key: "n", label: "Seen on", icon: ChartLineUpIcon, value: plural(b.days_seen, "day"), note: `${int(b.events)} calls` }, { key: "a", label: "To look at", icon: WarningDiamondIcon, value: open.length, note: `${b.anomalies.length} unusual in all` }]} />
            <div className="mt-4 grid grid-cols-1 gap-4">
              <Panel title="What does not fit">{b.anomalies.length ? <AnomalyList items={[...b.anomalies].sort((x, y) => Number(y.status === "new") - Number(x.status === "new"))} /> : <Empty title="Nothing unusual" className="py-6">It does what it always did.</Empty>}</Panel>
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                <Panel title="Calls per day" about="30 days"><Columns label={`Calls per day by ${b.name}`} data={b.daily} series={[{ key: "count", label: "Calls", color: "var(--series-1)" }]} when={dayMonth} /></Panel>
                <Panel title="When it works" about="By day and hour, darker means more"><WeekHours hours={b.hours} label={`When ${b.name} works`} /></Panel>
                <Panel title="What it does"><Bars label="What it does" max={100} data={list(b.actions)} /></Panel>
                <Panel title="What it touches"><Bars label="What it touches" max={100} data={list(b.resources)} /></Panel>
                <Panel title="Where from, by network"><Bars label="Networks" max={100} data={list(b.networks)} /></Panel>
                <Panel title="Where from, by country"><Bars label="Countries" max={100} data={list(b.countries, country)} /></Panel>
              </div>
            </div>
          </Page>
        );
      }}
    </Load>
  );
}
