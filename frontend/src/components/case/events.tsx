"use client";
import { ClockCounterClockwiseIcon, DotsThreeVerticalIcon, FunnelIcon, ListMagnifyingGlassIcon, ProhibitIcon } from "@phosphor-icons/react";
import { ArrowDown, ArrowUp, Info } from "lucide-react";
import { cn } from "@/lib/cn";
import { int } from "@/lib/format";
import { useFor } from "@/lib/hooks";
import { Severity } from "../labels";
import { Badge, Button, Copy, Dialog, Empty, IconButton, Loading, Menu, Note, Panel, Problem, Rows, Select, Table, Tip, type Row } from "../ui";
import { chosen, EventFilters, NONE } from "./event-filters";
import { ActorMark, iso, service, short, useCase, useCaseGet, utcFull, utcRow, type Ev, type Summary } from "./kit";

type Page = { rows: Ev[]; total: number; capped: boolean; all: number };
const SIZES = [25, 50, 100, 250];
/** Which page of a list, starting over when what is listed changes. */
export function usePages(key: string, first: number) {
  const [size, setSize] = useFor("size", first), [page, setPage] = useFor(`${key}|${size}`, 1);
  return { page, size, offset: (page - 1) * size, setPage, setSize };
}
export function Pages({ at, total, more, sizes }: { at: ReturnType<typeof usePages>; total: number; more?: boolean; sizes?: number[] }) {
  const last = Math.ceil(total / at.size);
  if (last < 2 && !(sizes && total > sizes[0])) return null;
  return (
    <nav aria-label="Pages" className="flex flex-wrap items-center justify-between gap-3 border-t px-5 py-2.5 text-sm text-ink-2">
      <span className="num">{at.offset + 1}–{Math.min(total, at.offset + at.size)} of {int(total)}{more && " or more"}</span>
      <span className="flex items-center gap-2">
        {sizes && <Select aria-label="How many on one page" value={at.size} onChange={(e) => at.setSize(Number(e.target.value))} className="w-32 max-md:hidden [&_select]:h-8 [&_select]:text-sm">{sizes.map((n) => <option key={n} value={n}>{n} a page</option>)}</Select>}
        <Button size="sm" disabled={at.page <= 1} onClick={() => at.setPage(at.page - 1)}>Previous</Button>
        <Button size="sm" disabled={at.page >= last} onClick={() => at.setPage(at.page + 1)}>Next</Button>
      </span>
    </nav>
  );
}

const COLUMNS: [label: string, sort: string, cut?: number][] = [["Time (UTC)", "time"], ["Event", "event"], ["Identity", "actor"], ["Service", "service", 4], ["Address", "ip"], ["Region", "region", 3], ["Session", "", 1], ["Error", "error", 5]];
/** Every record of the case. Each value narrows the list to itself, and each one can be left out. */
export function Events({ s }: { s: Summary }) {
  const { filters, patch, event } = useCase(), key = JSON.stringify(filters), at = usePages(key, 100), q = useCaseGet<Page>("/events", { ...filters, limit: at.size, offset: at.offset }), d = q.data, sort = filters.sort ?? "-time", order = (k: string) => patch({ sort: ((x) => (x === "-time" ? undefined : x))(sort === `-${k}` ? k : sort === k ? "-time" : `-${k}`) });
  const on = chosen(filters), timed = filters.range || filters.from || filters.to, last = on.at(-1)?.key;
  return (
    <Panel body="p-0">
      <EventFilters total={d?.total} all={d?.all} capped={d?.capped} />
      {s.pruned && <Note icon={Info} className="mx-5 mt-4">After an analysis only the events that prove something are kept{s.kept_events != null && <>: <b className="num font-semibold">{int(s.kept_events)}</b> of {int(s.events)}</>}. The totals on the overview count all of them.</Note>}
      {q.error && !d ? <Problem error={q.error} retry={() => q.refetch()} /> : !d ? <Loading rows={9} /> : !d.total ? (
        <Empty icon={ListMagnifyingGlassIcon} title="No event matches" action={(on.length > 0 || timed) && <>{last && on.length + (timed ? 1 : 0) > 1 && <Button size="sm" onClick={() => patch({ [last]: undefined })}>Take off the last filter</Button>}<Button size="sm" onClick={() => patch(NONE)}>Clear all filters</Button></>}>{on.length || timed ? "No event fits all the filters at once." : "This case has no events yet."}</Empty>
      ) : (
        <div className={cn(q.isPlaceholderData && "opacity-60 transition-opacity")}>
          <Table label="Events" className="rounded-none" head={COLUMNS.map(([label, k, cut]) => {
            const is = k && sort.replace(/^-/, "") === k, Arrow = is && !sort.startsWith("-") ? ArrowUp : ArrowDown;
            return { cut, name: k === "time" ? "When" : label, label: k ? <button type="button" title={`Sort by ${label.toLowerCase()}`} aria-label={`${label}${is ? sort.startsWith("-") ? ", highest first" : ", lowest first" : ""}, sort`} onClick={() => order(k)} className={cn("group inline-flex items-center gap-1 rounded-sm hover:text-ink", is && "text-ink")}>{label}<Arrow aria-hidden className={cn("size-3.5 transition-opacity", !is && "opacity-0 group-hover:opacity-50 group-focus-visible:opacity-50")} /></button> : label };
          })}>
            {d.rows.map((e) => (
              <tr key={e.event_id} onClick={() => event(e.event_id)} className="group/row cursor-pointer">
                <td className="num whitespace-nowrap text-ink-2">{utcRow(e.event_time)}</td>
                <td><span className="relative flex w-fit items-center gap-2"><button type="button" onClick={(x) => { x.stopPropagation(); event(e.event_id); }} className="max-w-56 truncate text-left font-medium underline-offset-2 hover:underline">{e.event_name}</button>{e.write && <Tip text="This call changes something"><span><Badge>Write</Badge></span></Tip>}<Sift k="event_name" v={e.event_name} what="event" /></span></td>
                <td><Cell k="actor" v={e.actor} what="identity" max="max-w-52" text={short(e.actor)} /></td>
                <td><Cell k="source" v={e.event_source} what="service" text={service(e.event_source)} /></td>
                <td><Cell k="ip" v={e.source_ip} what="address" mono /></td>
                <td><Cell k="region" v={e.aws_region} what="region" /></td>
                <td><Cell k="session" v={e.session_name} what="session" max="max-w-36" /></td>
                <td>{e.error_code ? <span className="text-bad-ink"><Cell k="error" v={e.error_code} what="error" max="max-w-44" /></span> : <span className="text-ink-3">–</span>}</td>
              </tr>
            ))}
          </Table>
          <Pages at={at} total={d.total} more={d.capped} sizes={SIZES} />
        </div>
      )}
    </Panel>
  );
}
/** Leaves a value out. Shown when somebody points at its row, and always reachable by keyboard. */
function Sift({ k, v, what }: { k: string; v: string; what: string }) {
  const { patch } = useCase();
  return <button type="button" aria-label={`Leave out ${what} ${v}`} title={`Leave out this ${what}`} onClick={(e) => { e.stopPropagation(); patch({ [k]: undefined, [`not_${k}`]: v }); }} className="absolute left-full top-1/2 -translate-y-1/2 rounded-sm p-1 text-ink-3 opacity-0 transition-opacity hover:bg-active hover:text-ink focus-visible:opacity-100 group-hover/row:opacity-100 max-md:hidden"><ProhibitIcon className="size-3.5" /></button>;
}
function Cell({ k, v, what, text, mono, max = "max-w-40" }: { k: string; v: string | null; what: string; text?: string; mono?: boolean; max?: string }) {
  const { patch } = useCase();
  if (!v) return <span className="text-ink-3">–</span>;
  return <span className="relative flex w-fit items-center"><button type="button" title={`${v}\nShow only this ${what}`} onClick={(e) => { e.stopPropagation(); patch({ [k]: v, [`not_${k}`]: undefined }); }} className={cn("truncate rounded-sm text-left underline-offset-2 hover:text-brand-ink hover:underline", max, mono && "font-mono text-[0.92em]")}>{text ?? v}</button><Sift k={k} v={v} what={what} /></span>;
}

/* ---- one event ----------------------------------------------------------------------------- */
type Raw = { eventName: string; eventTime: string; eventSource?: string; errorCode?: string; errorMessage?: string; readOnly?: boolean; eventCategory?: string; sourceIPAddress?: string; awsRegion?: string; recipientAccountId?: string; userAgent?: string; userIdentity?: { type?: string; accessKeyId?: string } };
type One = { event: Raw; actor: string; session_name: string | null; sources: string; partial?: boolean; file: string | null; file_id: number | null; findings: { id: string; title: string; severity: string; cleared: boolean }[] };
export function EventDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const { go, narrow, finding } = useCase(), q = useCaseGet<One>(`/events/${encodeURIComponent(id)}`), d = q.data, e = d?.event;
  const around = () => { const t = Date.parse(e!.eventTime); go("events", { from: iso(t - 300_000), to: iso(t + 300_000) }); };
  const line = (label: string, k: string, v?: string | null, text?: React.ReactNode): Row | false => Boolean(v) && [label, <span key={k} className="flex items-start justify-between gap-2"><span className="min-w-0 wrap-anywhere">{text ?? v}</span><Menu trigger={<IconButton label={`Filter by ${label.toLowerCase()}`} className="-my-1.5 !size-8"><DotsThreeVerticalIcon weight="bold" /></IconButton>} items={[{ label: "Show only these events", icon: <FunnelIcon />, onSelect: () => narrow({ [k]: v!, [`not_${k}`]: undefined }) }, { label: "Leave these events out", icon: <ProhibitIcon />, onSelect: () => narrow({ [k]: undefined, [`not_${k}`]: v! }) }, null, { label: "Everything with this value", icon: <ListMagnifyingGlassIcon />, onSelect: () => go("events", { [k]: v! }) }]} /></span>];
  const mono = (v?: string | null) => <span className="font-mono text-[0.92em]">{v}</span>, raw = e ? JSON.stringify(e, null, 2) : "";
  return (
    <Dialog open side onClose={onClose} face={d && <ActorMark actor={d.actor} className="size-12 rounded-lg" />} title={e?.eventName ?? "Event"} about={e && `${utcFull(e.eventTime)} UTC`} tools={e && <Button size="sm" look="quiet" onClick={around}><ClockCounterClockwiseIcon />5 minutes around it</Button>}>
      {q.error ? <Problem error={q.error} retry={() => q.refetch()} className="mx-0" /> : !d || !e ? <Loading rows={7} className="p-0" /> : (
        <>
          <div className="mb-5 flex flex-wrap gap-2">{e.errorCode ? <Badge tone="bad">Refused or failed</Badge> : <Badge tone="good">Worked</Badge>}<Badge>{e.readOnly === false ? "Changes something" : "Reads only"}</Badge>{e.eventCategory === "Data" && <Badge>Data event</Badge>}</div>
          {e.errorMessage && <Note tone="bad" icon={Info} className="mb-5">{e.errorMessage}</Note>}
          <Rows items={[line("Identity", "actor", d.actor, mono(d.actor)), line("Session", "session", d.session_name), line("Access key", "key", e.userIdentity?.accessKeyId, mono(e.userIdentity?.accessKeyId)), line("Event", "event_name", e.eventName), line("Service", "source", service(e.eventSource)), line("Address", "ip", e.sourceIPAddress, mono(e.sourceIPAddress)), line("Region", "region", e.awsRegion), line("Account", "account", e.recipientAccountId), line("Error", "error", e.errorCode), Boolean(e.userAgent) && ["Program", e.userAgent] as Row, line("File", "file", d.file_id === null ? null : String(d.file_id), d.file), ["Found in", d.sources] as Row].filter((x): x is Row => Boolean(x))} />
          {d.findings.length > 0 && <section className="mt-8"><h3 className="mb-2 text-md">Part of these findings</h3><ul className="divide-y rounded-lg border">{d.findings.map((f) => <li key={f.id}><button type="button" onClick={() => finding(f.id)} className="item flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-soft"><Severity value={f.severity} bare /><span className={cn("min-w-0 flex-1", f.cleared && "text-ink-3")}>{f.title}</span>{f.cleared && <Badge tone="good">Expected</Badge>}</button></li>)}</ul></section>}
          <section className="mt-8"><div className="mb-2 flex items-center justify-between"><h3 className="text-md">The record itself</h3><Copy size="sm" text={raw}>Copy</Copy></div><pre tabIndex={0} aria-label="The record itself" className="max-h-[28rem] overflow-auto rounded-lg border bg-soft p-4 font-mono text-xs leading-relaxed text-ink-2">{raw}</pre></section>
        </>
      )}
    </Dialog>
  );
}
