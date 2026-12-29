"use client";
import { ChartLineUpIcon, CheckCircleIcon, ClockIcon, DatabaseIcon, DesktopIcon, GlobeHemisphereWestIcon, LightningIcon, PulseIcon, WarningDiamondIcon, WifiHighIcon, XCircleIcon, type Icon } from "@phosphor-icons/react";
import { Binoculars, Check, CheckCheck, ScrollText } from "lucide-react";
import { useParams } from "next/navigation";
import { cn } from "@/lib/cn";
import { country, date, dayMonth, human, int, percent, plural } from "@/lib/format";
import { useCan, useGet } from "@/lib/hooks";
import type { BehaveFull, Part, Signal } from "@/lib/types";
import { bare, OddCards, useDecide } from "@/components/anomaly";
import { Lines, Radar, RadarKey, Shares, WeekHours, type Spoke } from "@/components/charts";
import { byHour, freshOf, misfit, span, spokes, weekdays } from "@/components/genome";
import { PlatformTile } from "@/components/brand";
import { SEVS, Status, TypeTag } from "@/components/labels";
import { Stats } from "@/components/stats";
import { Button, Empty, LinkButton, Load, Page, Panel } from "@/components/ui";

export default function BehaviourPage() {
  const { id } = useParams<{ id: string }>(), q = useGet<BehaveFull>(`/behaviour/${id}`, undefined, { keep: false }), can = useCan(), decide = useDecide();
  return (
    <Load q={q} page>
      {(b) => {
        const open = b.anomalies.filter((a) => a.status === "new"), odd = new Set(b.anomalies.map((a) => a.observed)), share = (v: Part[], kind: string, name = (x: string) => x) => v.map((p) => ({ key: p.name, name: name(p.name), share: p.share, isNew: b.anomalies.some((a) => a.kind === kind && a.observed === p.name) })), fresh = freshOf(b.anomalies), traits = spokes({ ...b, fresh, seen: { actions: b.actions.length, resources: b.resources.length, networks: b.networks.length, countries: b.countries.length, devices: b.signals?.find((s) => s.signal === "device_os")?.values.filter((v) => v.status === "learned").length ?? 0 }, day: byHour(b.hours), mean: b.daily_mean, spread: b.daily_stddev, fails: b.error_rate }), off = misfit(fresh), watched = b.source === "monitor", person = b.about === "user", what = watched ? "sign-ins" : "calls", What = watched ? "Sign-ins" : "Calls", usual = (b.actions.length ? b.actions : b.resources).filter((a) => !odd.has(a.name)).slice(0, 4).map((a) => a.name).join(", ") || "nothing else";
        return (
          <Page wide back={{ href: "/genome", label: "Genome" }} face={<PlatformTile name={b.platform} type={b.type} className="size-12" />} title={b.name} about={<span className="flex flex-wrap items-center gap-2"><TypeTag type={b.type} platform={b.platform} /><Status value={b.status} /><span>{b.status === "learning" ? "Learning since" : "Learned from"} {date(b.learned_from)}{b.status !== "learning" && ` to ${date(b.learned_to)}`}</span></span>}
            actions={<><LinkButton href={`/activity?identity=${b.id}`}><ScrollText />All {what}</LinkButton><LinkButton href={`/records/${b.id}`}>Open the identity</LinkButton>{can("write") && <LinkButton look="primary" href={`/investigations?new=${b.id}`}><Binoculars />Investigate</LinkButton>}</>}>
            <Stats label="Habits in numbers" items={[{ key: "d", label: `${What} a day`, icon: PulseIcon, value: int(Math.round(b.daily_mean)), note: `Give or take ${int(Math.round(b.daily_stddev))}` }, { key: "e", label: "Fail", icon: XCircleIcon, value: percent(Math.round(b.error_rate * 1000) / 10), note: `Of all ${what}` }, { key: "n", label: "Seen on", icon: ChartLineUpIcon, value: plural(b.days_seen, "day"), note: `${int(b.events)} ${what}` }, { key: "a", label: "To look at", icon: WarningDiamondIcon, value: open.length, note: `${b.anomalies.length} unusual in all` }]} />
            <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-4 xl:grid-cols-2">
              <Panel className="xl:col-span-2" title="Lately, against what is normal" about="Each step outside the ring is one more thing it never did before" actions={<RadarKey />} body="p-0">
                <div className="grid border-t lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
                  <div className="flex flex-col justify-center gap-5 bg-soft/60 px-4 py-6 max-lg:border-b lg:border-r"><Radar large spokes={traits} label={`${b.name} lately, against its normal`} className="w-full" /><p className={cn("flex items-center justify-center gap-2 text-center", off.length ? "font-medium text-bad-ink" : "text-ink-2")}>{off.length ? <WarningDiamondIcon aria-hidden weight="fill" className="size-[18px] shrink-0" /> : <CheckCircleIcon aria-hidden weight="fill" className="size-[18px] shrink-0 text-good" />}{off.length ? off.join(", ").replace(/^./, (c) => c.toUpperCase()) : "Everything it did lately fits"}</p></div>
                  <Habits b={b} traits={traits} />
                </div>
              </Panel>
              <Panel className="xl:col-span-2" title={`${What} against what is normal`} about="30 days. The band is its normal range, a dot is a day with something that does not fit."><Lines area label={`${What} per day by ${b.name}`} height={240} data={b.daily} series={[{ key: "count", label: What, color: "var(--series-1)" }]} when={dayMonth} band={[Math.max(0, b.daily_mean - b.daily_stddev), b.daily_mean + b.daily_stddev, "Normal"]} marks={b.anomalies.map((a) => ({ date: a.last_at.slice(0, 10), text: bare({ ...a, principal_name: b.name }) }))} /></Panel>
              <Panel className="xl:col-span-2" title="What does not fit" about={b.anomalies.length > 0 && `Usually it ${watched ? "uses" : "does"} ${usual}`} body={b.anomalies.length ? "p-0" : undefined} actions={can("write") && open.length > 1 && <Button size="sm" busy={decide.isPending} onClick={() => decide.mutate({ ids: open.map((a) => a.id), action: "expected" })}><CheckCheck />All were expected</Button>}>{b.anomalies.length ? <OddCards className="rounded-b-lg border-t bg-soft/60 p-4 sm:p-5" items={[...b.anomalies].sort((x, y) => Number(y.status === "new") - Number(x.status === "new") || SEVS.indexOf(x.severity) - SEVS.indexOf(y.severity)).map((a) => ({ ...a, principal_name: b.name }))} /> : <Empty title="Nothing unusual" className="py-6">It does what it always did.</Empty>}</Panel>
              <Panel title="When it works" about="By day and hour in UTC, darker means more"><WeekHours hours={b.hours} label={`When ${b.name} works`} /></Panel>
              {watched ? <Panel title={person ? "Apps it opens" : "What it signs in to"}><Shares label={person ? "Apps it opens" : "What it signs in to"} items={person ? share(b.actions, "new_app") : share(b.resources, "new_resource")} /></Panel> : <><Panel title="What it does"><Shares label="What it does" items={share(b.actions, "new_action")} /></Panel>
              <Panel title="What it touches"><Shares label="What it touches" items={share(b.resources, "new_resource")} /></Panel></>}
              <Panel title="Where it comes from"><h3 className="mb-3 text-sm text-ink-2">Countries</h3><Shares label="Countries" items={share(b.countries, "new_country", country)} /><h3 className="mb-3 mt-6 border-t pt-5 text-sm text-ink-2">Networks</h3><Shares label="Networks" items={share(b.networks, "new_network")} /></Panel>
              {watched && <Panel title="How it signs in" about="What the monitor has learned, and on how many days it was seen"><Ways signals={b.signals} /></Panel>}
            </div>
          </Page>
        );
      }}
    </Load>
  );
}

const learned = (b: BehaveFull, k: string) => b.signals?.find((s) => s.signal === k)?.values.filter((v) => v.status === "learned").map((v) => v.value) ?? [];
const devices = (b: BehaveFull) => { const l = learned(b, "device_os"); return [l.slice(0, 2).join(", "), l.length > 2 ? `and ${l.length - 2} more` : ""]; };
const NET: Record<string, string> = { isp: "Internet provider", cloud: "Cloud provider", hosting: "Hosting company", vpn: "VPN", mobile: "Mobile network", corporate: "Company network" };
const WAYS: [string, string][] = [["credential_type", "Signs in with"], ["auth_method", "Proves itself with"], ["device_os", "Device"], ["device_trust", "Device state"], ["browser", "Browser"], ["client_app", "Program"], ["network_class", "Kind of network"], ["failure_code", "Failures it has"]];
/** The other things the monitor watches, each with what it has learned. What is new and not learned yet is marked. */
function Ways({ signals }: { signals: Signal[] }) {
  const rows = WAYS.flatMap(([k, label]) => { const s = signals.find((x) => x.signal === k); return s?.values.length ? [{ k, label, s }] : []; });
  if (!rows.length) return <p className="text-ink-2">Nothing learned yet.</p>;
  return <dl className="-my-2.5 divide-y">{rows.map(({ k, label, s }) => <div key={k} className="grid gap-x-4 gap-y-1 py-2.5 sm:grid-cols-[10rem_minmax(0,1fr)]"><dt className="text-ink-2">{label}</dt><dd className="space-y-1">{s.values.slice(0, 4).map((v) => <p key={v.value} className="flex items-baseline justify-between gap-3"><span className="min-w-0 truncate" title={v.value}>{k === "failure_code" ? `Code ${v.value}` : k === "network_class" ? NET[v.value] ?? human(v.value) : human(v.value)}{v.status !== "learned" && <span className="ml-2 rounded-sm bg-bad-soft px-1.5 py-0.5 text-xs font-medium text-bad-ink">New</span>}</span><span className="num shrink-0 text-sm text-ink-2">{plural(v.days, "day")}</span></p>)}{s.total > 4 && <p className="text-sm text-ink-2">and {s.total - 4} more</p>}</dd></div>)}</dl>;
}
const SIGN: Record<string, Icon> = { resources: DatabaseIcon, devices: DesktopIcon, actions: LightningIcon, hours: ClockIcon, calls: PulseIcon, fails: XCircleIcon, networks: WifiHighIcon, countries: GlobeHemisphereWestIcon };
/** Trait by trait: what is normal, and beside it what is new. */
function Habits({ b, traits }: { b: BehaveFull; traits: Spoke[] }) {
  const old = (v: Part[], kind: string, name = (x: string) => x) => { const l = v.filter((p) => !b.anomalies.some((a) => a.kind === kind && a.status !== "expected" && a.observed === p.name)).map((p) => name(p.name)); return [l.slice(0, 2).join(", "), l.length > 2 ? `and ${l.length - 2} more` : ""]; };
  const say: Record<string, string[]> = { ...(b.source === "monitor" ? { ...(b.about === "user" ? { actions: old(b.actions, "new_app") } : { resources: old(b.resources, "new_resource") }), devices: devices(b) } : { actions: old(b.actions, "new_action") }), networks: old(b.networks, "new_network"), countries: old(b.countries, "new_country", country), hours: [weekdays(b.hours), `${span(byHour(b.hours)).replace(/^./, (c) => c.toUpperCase())}, UTC`], calls: [`${int(Math.round(b.daily_mean))} a day`, `Give or take ${int(Math.round(b.daily_stddev))}`] };
  return (
    <table className="w-full table-fixed text-left"><caption className="sr-only">What is normal and what is new</caption>
      <thead className="text-sm text-ink-2 max-sm:sr-only"><tr className="border-b"><th scope="col" className="w-[28%] px-5 py-2.5 font-normal">Trait</th><th scope="col" className="px-3 py-2.5 font-normal">Normal</th><th scope="col" className="px-5 py-2.5 font-normal">New lately</th></tr></thead>
      <tbody className="divide-y">{traits.map((t) => { const Sign = SIGN[t.key] ?? PulseIcon, [main, more] = say[t.key] ?? [t.normal]; return (
        <tr key={t.key} className="align-top max-sm:block max-sm:px-5 max-sm:py-3.5"><th scope="row" className="px-5 py-3.5 font-normal max-sm:block max-sm:p-0"><span className="flex items-center gap-2 text-ink-2"><Sign aria-hidden className="size-4 shrink-0" /><span className="min-w-0 truncate">{t.label}</span></span></th>
          <td className="px-3 py-3.5 max-sm:block max-sm:p-0 max-sm:pt-1"><span className="line-clamp-2 wrap-anywhere">{t.unknown ? <span className="text-ink-3">{t.normal}</span> : main || t.normal}</span>{more && !t.unknown && <span className="block text-sm text-ink-2">{more}</span>}</td>
          <td className="px-5 py-3.5 max-sm:block max-sm:p-0 max-sm:pt-1">{t.out ? <ul className="space-y-0.5 text-bad-ink">{t.fresh?.replace(/^New: /, "").replace(/ and (\d+ more)$/, ", and $1").split(", ").map((x) => <li key={x} className="truncate" title={x}>{x}</li>)}</ul> : <span className="flex items-center gap-1.5 text-ink-3 max-sm:hidden"><Check aria-hidden className="size-4" />Nothing</span>}</td></tr>); })}</tbody>
    </table>
  );
}
