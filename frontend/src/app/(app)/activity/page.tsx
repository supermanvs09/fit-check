"use client";
import { EyeIcon, FingerprintIcon, GlobeSimpleIcon, PencilSimpleIcon, PulseIcon } from "@phosphor-icons/react";
import { CalendarDays, Info, X } from "lucide-react";
import { Popover } from "radix-ui";
import { useState } from "react";
import type { Query } from "@/lib/api";
import { country, date, dateTime, dayMonth, inDays, int, isoDay, percent, plural, time } from "@/lib/format";
import { useGet, useSetParams } from "@/lib/hooks";
import type { Event, PageOf, Rec, Summary } from "@/lib/types";
import { Bars, Lines } from "@/components/charts";
import { PlatformTile } from "@/components/brand";
import { FilterBar, useList } from "@/components/lists";
import { EventTable } from "@/components/record";
import { Stats } from "@/components/stats";
import { Badge, Button, Empty, Field, Input, Load, Note, Page, Pager, Panel, Segmented, Tile, hueOf } from "@/components/ui";

const Flag = ({ code }: { code: string }) => <span aria-hidden className="tag grid size-6 shrink-0 place-items-center rounded-[6px] text-[10px] font-semibold" style={{ "--h": hueOf(code) } as React.CSSProperties}>{code}</span>;
const Kind = ({ write }: { write: boolean }) => <Tile icon={write ? PencilSimpleIcon : EyeIcon} hue={write ? 62 : 232} className="size-6 rounded-[6px]" />;
const WINDOWS = [["1h", "1 hour"], ["6h", "6 hours"], ["24h", "24 hours"], ["3d", "3 days"], ["7d", "7 days"], ["30d", "30 days"], ["90d", "90 days"]];
/** A period of one's own, from one day to another. */
function Dates({ from, to, set }: { from: string | null; to: string | null; set: (from: string, to: string) => void }) {
  const [open, setOpen] = useState(false), today = isoDay(new Date()), [a, setA] = useState(from ?? inDays(-7)), [b, setB] = useState(to ?? today);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild><Button size="sm" className="h-[34px] max-md:h-10" aria-pressed={Boolean(from)}><CalendarDays />{from ? `${date(from)} to ${date(to ?? today)}` : "Dates"}</Button></Popover.Trigger>
      <Popover.Portal><Popover.Content align="end" sideOffset={6} collisionPadding={12} className="pop-in z-50 w-72 rounded-lg border bg-surface p-4 shadow-pop">
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); set(a, b); setOpen(false); }}>
          <Field label="From"><Input type="date" required min={inDays(-400)} max={b || today} value={a} onChange={(e) => setA(e.target.value)} /></Field><Field label="To and including"><Input type="date" required min={a} max={today} value={b} onChange={(e) => setB(e.target.value)} /></Field>
          <div className="flex justify-end gap-2 pt-1">{from && <Button onClick={() => { set("", ""); setOpen(false); }}>Clear</Button>}<Button type="submit" look="primary">Show</Button></div>
        </form></Popover.Content></Popover.Portal>
    </Popover.Root>
  );
}
export default function ActivityPage() {
  const set = useSetParams(), list = useList<Event>("/activity", { fixed: { window: "7d" }, fields: [
    { key: "window", label: "Period", options: [] }, { key: "from", label: "From", options: [], send: (v) => ({ from: new Date(`${v}T00:00:00`).toISOString() }) }, { key: "to", label: "To", options: [], send: (v) => ({ to: new Date(new Date(`${v}T00:00:00`).getTime() + 86_400_000).toISOString() }) }, { key: "identity", param: "principal_id", label: "Identity", options: [] }, { key: "service", label: "Service", options: [] }, { key: "action", label: "Action", options: [] },
    { key: "result", label: "Result", options: [["success", "Allowed"], ["denied", "Refused"], ["error", "Failed"]] }, { key: "changes", param: "is_write", label: "Kind", options: [["1", "Changes something"], ["0", "Only reads"]], send: (v) => ({ is_write: v === "1" }) }, { key: "country", label: "Country", options: [] }, { key: "ip", label: "Address", options: [] }] });
  const p = list.params, window = p.get("window") ?? "7d", rest: Query = JSON.parse(list.key); delete rest.page; delete rest.page_size;
  const sum = useGet<Summary>("/activity/summary", rest), s = sum.data, who = p.get("identity"), rec = useGet<Rec>(who ? `/records/${who}` : null).data;
  const chips = ([["identity", rec?.name ?? "One identity"], ["service", p.get("service")], ["action", p.get("action")], ["country", country(p.get("country"))], ["ip", p.get("ip")]] as const).filter(([k]) => p.get(k));
  const pages = list.q.data?.pagination as (PageOf<Event>["pagination"] & { more?: boolean }) | undefined;
  return (
    <Page wide back={who ? { href: `/records/${who}`, label: rec?.name ?? "The identity" } : { href: "/home", label: "Home" }} title="Activity" about="Calls that machine identities made, from the logs of the platforms you connected." actions={<><Segmented label="Period" value={p.get("from") ? "" : window} onChange={(v) => set({ window: v === "7d" ? "" : v, from: "", to: "" })} items={WINDOWS.map(([key, label]) => ({ key, label }))} /><Dates from={p.get("from")} to={p.get("to")} set={(from, to) => set({ from, to, window: "" })} /></>}>
      <Stats label="Activity in numbers" items={[
        { key: "t", label: "Calls", icon: PulseIcon, value: s ? int(s.total) : "–", note: s && `${int(s.denied)} refused, ${int(s.errors)} failed` }, { key: "w", label: "Change something", icon: PencilSimpleIcon, value: s ? int(s.writes) : "–", note: s && s.total > 0 && `${percent(Math.round((s.writes / s.total) * 100))} of all` },
        { key: "i", label: "Identities", icon: FingerprintIcon, value: s ? int(s.identities) : "–", note: "Were active" }, { key: "a", label: "Addresses", icon: GlobeSimpleIcon, value: s ? int(s.addresses) : "–", note: s && plural(s.countries.length, "country", "countries") }]} />
      <Panel title="Calls" about={s?.step === "hour" ? "Per hour" : "Per day"} className="mt-4"><Load q={sum}>{(d) => d.total ? <Lines area label="Calls over time" height={190} data={d.series.map((x) => ({ date: x.at, ok: x.total - x.denied - x.errors, errors: x.errors, denied: x.denied }))} series={[{ key: "ok", label: "Allowed", color: "var(--series-1)" }, { key: "errors", label: "Failed", color: "var(--ink-3)" }, { key: "denied", label: "Refused", color: "var(--series-2)" }]} when={d.step === "hour" ? (x) => (["1h", "6h", "24h"].includes(window) && !p.get("from") ? time(x) : dateTime(x)) : dayMonth} /> : <Empty title="No calls" className="py-6">Nothing in this period fits.</Empty>}</Load></Panel>
      {s && s.total > 0 && (
        <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-3">
          <Panel title="Busiest identities"><Bars label="Busiest identities" data={s.identities_top.map((x) => ({ key: x.id, face: <PlatformTile name={x.platform} type={x.type} className="size-6 rounded-[6px]" />, label: s.identities_top.some((y) => y.name === x.name && y.id !== x.id) && x.connection_name ? `${x.name}, ${x.connection_name}` : x.name, value: x.count }))} onPick={(k) => set({ identity: k === who ? "" : k })} picked={who ?? ""} /></Panel>
          <Panel title="What they do"><Bars label="Actions" data={s.actions.map((x) => ({ key: x.name, face: <Kind write={x.is_write} />, label: x.name, value: x.count }))} onPick={(k) => set({ action: k === p.get("action") ? "" : k })} picked={p.get("action") ?? ""} /></Panel>
          <Panel title="Where from"><Bars label="Countries" data={s.countries.map((x) => ({ key: x.name, face: <Flag code={x.name} />, label: country(x.name), value: x.count }))} onPick={(k) => set({ country: k === p.get("country") ? "" : k })} picked={p.get("country") ?? ""} /></Panel>
        </div>
      )}
      <div className="mt-6"><FilterBar list={list} placeholder="Identity, action or resource" /></div>
      {chips.length > 0 && <p className="mb-3 flex flex-wrap items-center gap-2">Only {chips.map(([k, v]) => <Badge key={k}>{v}<button type="button" aria-label={`Remove ${v}`} onClick={() => set({ [k]: "" })} className="-mr-0.5 rounded-sm hover:bg-active"><X className="size-3.5" /></button></Badge>)}</p>}
      <Panel body="p-0"><Load q={list.q}>{(d) => d.data.length ? <><EventTable rows={d.data} /><Pager at={d.pagination} onChange={(n) => list.set({ page: n > 1 ? String(n) : "" })} /></> : <Empty title={list.filtered || chips.length ? "Nothing matches" : "No calls yet"} action={(list.filtered || chips.length > 0) && <Button onClick={() => set(Object.fromEntries(["q", "result", "changes", ...chips.map(([k]) => k)].map((k) => [k, ""])))}>Clear the filters</Button>}>{list.filtered ? "Try a longer period or fewer filters." : "Calls show up once a connection sends its log."}</Empty>}</Load></Panel>
      {pages?.more && <Note icon={Info} className="mt-3">There are more than {int(pages.total_count)} calls. Filter or choose a shorter period to reach the older ones.</Note>}
    </Page>
  );
}
