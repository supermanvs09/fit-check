"use client";
import { ChartLineUpIcon, ClockIcon, DatabaseIcon, GlobeHemisphereWestIcon, LightningIcon, PulseIcon, WarningDiamondIcon, XCircleIcon } from "@phosphor-icons/react";
import { Binoculars, CheckCheck, ScrollText } from "lucide-react";
import { useParams } from "next/navigation";
import { country, date, dayMonth, int, percent, plural } from "@/lib/format";
import { useCan, useGet } from "@/lib/hooks";
import type { BehaveFull, Part } from "@/lib/types";
import { AnomalyList, bare, useDecide } from "@/components/anomaly";
import { Lines, Radar, Shares, WeekHours } from "@/components/charts";
import { byHour, span, spokes, steady, weekdays } from "@/components/genome";
import { PlatformTile } from "@/components/brand";
import { SEVS, Status, TypeTag } from "@/components/labels";
import { Stats } from "@/components/stats";
import { Button, Empty, LinkButton, Load, Page, Panel, Rows } from "@/components/ui";

export default function BehaviourPage() {
  const { id } = useParams<{ id: string }>(), q = useGet<BehaveFull>(`/behaviour/${id}`, undefined, { keep: false }), can = useCan(), decide = useDecide();
  return (
    <Load q={q} page>
      {(b) => {
        const open = b.anomalies.filter((a) => a.status === "new"), odd = new Set(b.anomalies.map((a) => a.observed)), share = (v: Part[], kind: string, name = (x: string) => x) => v.map((p) => ({ key: p.name, name: name(p.name), share: p.share, isNew: b.anomalies.some((a) => a.kind === kind && a.observed === p.name) })), traits = spokes({ ...b, day: byHour(b.hours), mean: b.daily_mean, spread: b.daily_stddev, odd: open.map((a) => a.kind) }), { most, least } = steady(traits), usual = b.actions.filter((a) => !odd.has(a.name)).slice(0, 4).map((a) => a.name).join(", ") || "nothing else";
        return (
          <Page wide back={{ href: "/genome", label: "Genome" }} face={<PlatformTile name={b.platform} type={b.type} className="size-12" />} title={b.name} about={<span className="flex flex-wrap items-center gap-2"><TypeTag type={b.type} platform={b.platform} /><Status value={b.status} /><span>Learned from {date(b.learned_from)} to {date(b.learned_to)}</span></span>}
            actions={<><LinkButton href={`/activity?identity=${b.id}`}><ScrollText />All calls</LinkButton><LinkButton href={`/records/${b.id}`}>Open the identity</LinkButton>{can("write") && <LinkButton look="primary" href={`/investigations?new=${b.id}`}><Binoculars />Investigate</LinkButton>}</>}>
            <Stats label="Habits in numbers" items={[{ key: "d", label: "Calls a day", icon: PulseIcon, value: int(Math.round(b.daily_mean)), note: `Give or take ${int(Math.round(b.daily_stddev))}` }, { key: "e", label: "Fail", icon: XCircleIcon, value: percent(Math.round(b.error_rate * 1000) / 10), note: "Of all calls" }, { key: "n", label: "Seen on", icon: ChartLineUpIcon, value: plural(b.days_seen, "day"), note: `${int(b.events)} calls` }, { key: "a", label: "To look at", icon: WarningDiamondIcon, value: open.length, note: `${b.anomalies.length} unusual in all` }]} />
            <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-4 xl:grid-cols-2">
              <Panel title="How steady it is" about="The further out, the more often it is the same" body="flex flex-col justify-center p-5"><Radar spokes={traits} label={`How steady ${b.name} is`} className="w-full max-w-[26rem]" />{traits.length > 2 && <p className="mt-4 text-center text-sm text-ink-2">Steadiest: <b className="font-medium text-ink">{most.label.toLowerCase()}</b>. Varies most: <b className="font-medium text-ink">{least.label.toLowerCase()}</b>.</p>}</Panel>
              <Panel title="What is normal" about={`Learned over ${plural(b.days_seen, "day")}`}><Rows className="gap-y-4" items={[["Works", <span key="w">{weekdays(b.hours)}<span className="block text-sm text-ink-2">{span(byHour(b.hours)).replace(/^./, (c) => c.toUpperCase())}, UTC</span></span>, ClockIcon], ["How much", <span key="m">{int(Math.round(b.daily_mean))} calls a day<span className="block text-sm text-ink-2">Give or take {int(Math.round(b.daily_stddev))}</span></span>, PulseIcon], ["Does", <span key="d" className="break-words">{b.actions[0]?.name ?? "Not known"}{b.actions.length > 1 && <span className="block text-sm text-ink-2">and {plural(b.actions.length - 1, "other action")}</span>}</span>, LightningIcon], ["Comes from", <span key="c">{b.countries[0] ? country(b.countries[0].name) : "Not known"}{b.networks[0] && <span className="block text-sm text-ink-2">{b.networks[0].name}</span>}</span>, GlobeHemisphereWestIcon], ["Touches", <span key="t" className="break-words">{b.resources[0]?.name ?? "Not known"}{b.resources.length > 1 && <span className="block text-sm text-ink-2">and {plural(b.resources.length - 1, "other")}</span>}</span>, DatabaseIcon]]} /></Panel>
              <Panel className="xl:col-span-2" title="Calls against what is normal" about="30 days. The band is its normal range, a dot is a day with something that does not fit."><Lines area label={`Calls per day by ${b.name}`} height={240} data={b.daily} series={[{ key: "count", label: "Calls", color: "var(--series-1)" }]} when={dayMonth} band={[Math.max(0, b.daily_mean - b.daily_stddev), b.daily_mean + b.daily_stddev, "Normal"]} marks={b.anomalies.map((a) => ({ date: a.last_at.slice(0, 10), text: bare({ ...a, principal_name: b.name }) }))} /></Panel>
              <Panel className="xl:col-span-2" title="What does not fit" about={b.anomalies.length > 0 && `Usually it does ${usual}`} actions={can("write") && open.length > 1 && <Button size="sm" busy={decide.isPending} onClick={() => decide.mutate({ ids: open.map((a) => a.id), action: "expected" })}><CheckCheck />All were expected</Button>}>{b.anomalies.length ? <AnomalyList items={[...b.anomalies].sort((x, y) => Number(y.status === "new") - Number(x.status === "new") || SEVS.indexOf(x.severity) - SEVS.indexOf(y.severity)).map((a) => ({ ...a, principal_name: b.name, expected: a.kind === "new_action" ? "" : a.expected }))} /> : <Empty title="Nothing unusual" className="py-6">It does what it always did.</Empty>}</Panel>
              <Panel title="When it works" about="By day and hour in UTC, darker means more"><WeekHours hours={b.hours} label={`When ${b.name} works`} /></Panel>
              <Panel title="What it does"><Shares label="What it does" items={share(b.actions, "new_action")} /></Panel>
              <Panel title="What it touches"><Shares label="What it touches" items={share(b.resources, "new_resource")} /></Panel>
              <Panel title="Where it comes from"><h3 className="mb-3 text-sm text-ink-2">Countries</h3><Shares label="Countries" items={share(b.countries, "new_country", country)} /><h3 className="mb-3 mt-6 border-t pt-5 text-sm text-ink-2">Networks</h3><Shares label="Networks" items={share(b.networks, "new_network")} /></Panel>
            </div>
          </Page>
        );
      }}
    </Load>
  );
}
