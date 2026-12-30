"use client";
import { CalendarDotsIcon } from "@phosphor-icons/react";
import { ChevronDown, Search, X } from "lucide-react";
import { Popover } from "radix-ui";
import { useId, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { int } from "@/lib/format";
import { Button, button, Field, Input } from "../ui";
import { short, useCase, useCaseGet, utc, utcDate, type Filters, type Values } from "./kit";

type Prop = { k: string; label: string; say?: (v: string) => string; only?: [value: string, label: string]; mono?: boolean };
/** What events can be narrowed by. Each can also be left out, except where there is only one choice. */
export const PROPS: Prop[] = [
  { k: "actor", label: "Identity", say: short }, { k: "event_name", label: "Event" }, { k: "source", label: "Service" }, { k: "ip", label: "Address", mono: true }, { k: "region", label: "Region" }, { k: "error", label: "Error" },
  { k: "account", label: "Account" }, { k: "type", label: "Identity type" }, { k: "session", label: "Session" }, { k: "key", label: "Access key", mono: true }, { k: "errors", label: "Result", only: ["1", "Failed"] }, { k: "writes", label: "Access", only: ["1", "Changes something"] },
];
const OTHER: Record<string, string> = { finding: "Finding", file: "File", q: "Contains" }, TIMES: [string, string][] = [["1h", "Last hour"], ["6h", "Last 6 hours"], ["24h", "Last 24 hours"], ["7d", "Last 7 days"], ["30d", "Last 30 days"]];
export const EVENT_KEYS = [...PROPS.flatMap((p) => (p.only ? [p.k] : [p.k, `not_${p.k}`])), ...Object.keys(OTHER), "from", "to", "range", "hour", "day"];
export const NONE = Object.fromEntries(EVENT_KEYS.map((k) => [k, undefined]));
/** The filters in words, the newest last. */
export const chosen = (f: Filters) => Object.entries(f).flatMap(([key, v]) => {
  const not = key.startsWith("not_"), k = not ? key.slice(4) : key, p = PROPS.find((x) => x.k === k);
  return p ? [{ key, label: p.label, not, text: p.only ? p.only[1] : p.say ? p.say(v) : v, full: v, mono: p.mono }] : OTHER[k] ? [{ key, label: OTHER[k], not, text: k === "q" ? `“${v}”` : `#${v}`, full: v, mono: false }] : [];
});
const PANEL = "pop-in z-[60] rounded-lg border bg-surface shadow-pop";

/** Type what you look for: a property, one of its values, or any word. What is chosen stands below and in the address of the page. */
export function EventFilters({ total, all, capped }: { total?: number; all?: number; capped?: boolean }) {
  const { filters, patch } = useCase(), [text, setText] = useState(""), [prop, setProp] = useState<Prop | null>(null), [not, setNot] = useState(false), [open, setOpen] = useState(false), [at, setAt] = useState(0), input = useRef<HTMLInputElement>(null), box = useRef<HTMLDivElement>(null), id = useId();
  const others = Object.fromEntries(Object.entries(filters).filter(([k]) => k !== "sort")), q = useCaseGet<Values>(prop && !prop.only && open ? "/event-values" : null, { ...others, field: prop?.k }), t = text.trim().toLowerCase(), tokens = chosen(filters);
  const values = prop?.only ? [{ value: prop.only[0], count: undefined, label: prop.only[1] }] : (prop ? q.data?.values ?? [] : []).map((v) => ({ ...v, label: prop?.say ? prop.say(v.value) : v.value }));
  type Choice = { key: string; label: string; count?: number; full?: string; go: () => void };
  const close = () => { setText(""); setProp(null); setNot(false); setAt(0); setOpen(false); };
  const take = (v: string) => { if (!prop) return; patch({ [prop.k]: not ? undefined : v, ...(!prop.only && { [`not_${prop.k}`]: not ? v : undefined }) }); close(); };
  const list: Choice[] = prop
    ? [...(t && !prop.only && !values.some((v) => v.value.toLowerCase() === t) ? [{ key: "own", label: `Use “${text.trim()}”`, go: () => take(text.trim()) }] : []), ...values.filter((v) => !t || v.value.toLowerCase().includes(t) || v.label.toLowerCase().includes(t)).slice(0, 60).map((v) => ({ key: v.value, label: v.label, full: v.value, count: v.count, go: () => take(v.value) }))]
    : [...PROPS.filter((p) => !t || p.label.toLowerCase().includes(t)).map((p) => ({ key: p.k, label: p.label, go: () => { setProp(p); setNot(false); setText(""); setAt(0); input.current?.focus(); } })), ...(t ? [{ key: "q", label: `Search for “${text.trim()}”`, go: () => { patch({ q: text.trim() }); close(); } }] : [])];
  const key = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setAt(Math.min(list.length - 1, at + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setAt(Math.max(0, at - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); if (open && (prop || t || at)) list[at]?.go(); else setOpen(true); }
    else if (e.key === "Escape" && open) { e.preventDefault(); close(); }
    else if (e.key === "Backspace" && !text && prop) { setProp(null); setAt(0); }
  };
  const narrowed = tokens.length > 0 || filters.from || filters.to || filters.range;
  return (
    <div className="space-y-3 border-b px-5 py-4">
      <div className="flex flex-wrap items-center gap-2">
        <Popover.Root open={open && (list.length > 0 || Boolean(prop))} onOpenChange={(v) => { if (!v) setOpen(false); }}>
          <Popover.Anchor asChild>
            <div ref={box} className="flex h-9 w-full min-w-0 items-center gap-2 rounded-md border border-line-strong bg-surface px-3 transition-colors focus-within:border-brand hover:border-ink-3/60 max-md:h-11 md:w-[26rem]" onClick={() => { setOpen(true); input.current?.focus(); }}>
              <Search aria-hidden className="size-4 shrink-0 text-ink-3" />
              {prop && <span className="flex shrink-0 items-center gap-1.5 text-sm"><b className="font-medium">{prop.label}</b>{prop.only ? "is" : <button type="button" title="Switch between is and is not" onClick={(e) => { e.stopPropagation(); setNot(!not); input.current?.focus(); }} className="rounded-sm bg-brand-soft px-1.5 py-0.5 font-medium text-brand-ink transition-colors hover:bg-active">{not ? "is not" : "is"}</button>}</span>}
              <input ref={input} type="search" data-search role="combobox" aria-label="Filter events" aria-expanded={open} aria-controls={id} aria-autocomplete="list" aria-activedescendant={open && list[at] ? `${id}-${at}` : undefined} value={text} placeholder={prop ? `Choose or type ${/^[AEIO]/.test(prop.label) ? "an" : "a"} ${prop.label.toLowerCase()}` : "Filter by identity, address, event, or search"} onFocus={() => setOpen(true)} onChange={(e) => { setText(e.target.value); setOpen(true); setAt(0); }} onKeyDown={key} className="h-full w-full min-w-0 bg-transparent outline-none placeholder:text-ink-3 max-md:text-[16px] [&::-webkit-search-cancel-button]:hidden" />
              {(text || prop) && <button type="button" aria-label="Clear what you typed" onClick={(e) => { e.stopPropagation(); setText(""); setProp(null); input.current?.focus(); }} className="rounded-sm p-0.5 text-ink-3 hover:bg-sunken hover:text-ink"><X className="size-3.5" /></button>}
            </div>
          </Popover.Anchor>
          <Popover.Portal>
            <Popover.Content align="start" sideOffset={5} collisionPadding={8} onOpenAutoFocus={(e) => e.preventDefault()} onCloseAutoFocus={(e) => e.preventDefault()} onInteractOutside={(e) => { if (box.current?.contains(e.target as Node)) e.preventDefault(); }} className={cn(PANEL, "w-(--radix-popover-trigger-width) min-w-72 p-1.5")}>
              <p className="px-3 pb-1 pt-1.5 text-sm text-ink-3">{prop ? `${prop.label} ${not ? "is not" : "is"}` : "Narrow by"}</p>
              <ul id={id} role="listbox" aria-label={prop ? prop.label : "Narrow by"} className="max-h-80 overflow-y-auto">
                {list.map((c, i) => <li key={c.key} id={`${id}-${i}`} role="option" aria-selected={i === at} ref={(e) => { if (i === at) e?.scrollIntoView({ block: "nearest" }); }} onPointerMove={() => setAt(i)} onMouseDown={(e) => e.preventDefault()} onClick={c.go} title={c.full} className={cn("flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 max-md:py-2.5", i === at && "bg-sunken")}><span className="min-w-0 flex-1 truncate">{c.label}</span>{c.count !== undefined && <span className="num shrink-0 text-sm text-ink-3">{int(c.count)}</span>}</li>)}
                {prop && !list.length && <li role="option" aria-selected={false} className="px-3 py-2 text-ink-2">{q.isFetching ? "Looking …" : q.error ? q.error.message : "None among these events"}</li>}
              </ul>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
        <Period />
        {total !== undefined && <span role="status" className="num ml-auto text-sm text-ink-2">{narrowed ? `${int(total)}${capped ? " or more" : ""} of ${int(all)} events` : `${int(all ?? total)} events`}</span>}
      </div>
      {tokens.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {tokens.map((x) => <span key={x.key} title={x.full} className="pop-in inline-flex max-w-full items-center rounded-md bg-brand-soft text-sm text-brand-ink"><span className="min-w-0 truncate py-1 pl-2.5">{x.label} {x.key === "q" ? "" : x.not ? "is not " : "is "}<b className={cn("font-medium", x.mono && "font-mono text-[0.92em]")}>{x.text}</b></span><button type="button" aria-label={`Take off ${x.label} ${x.text}`} onClick={() => patch({ [x.key]: undefined })} className="ml-1 rounded-r-md px-1.5 py-1.5 transition-colors hover:bg-active"><X className="size-3" /></button></span>)}
          <Button size="sm" look="quiet" onClick={() => patch(NONE)}>Clear</Button>
        </div>
      )}
    </div>
  );
}

const field = (v?: string, end?: boolean) => (!v ? "" : v.includes("T") ? new Date(v).toISOString().slice(0, 16) : `${v}T${end ? "23:59" : "00:00"}`), say = (v: string) => (v.includes("T") ? utc(v) : utcDate(v));
const period = (f: Filters) => (f.range ? TIMES.find(([k]) => k === f.range)?.[1] ?? f.range : f.hour ? `${utc(`${f.hour}:00:00Z`)}, one hour` : f.day ? utcDate(f.day) : f.from && f.to ? (f.from === f.to ? say(f.from) : `${say(f.from)} to ${say(f.to)}`) : f.from ? `From ${say(f.from)}` : f.to ? `Until ${say(f.to)}` : "");
/** The time to look at: from the end of the logs back, or two exact moments. */
function Period() {
  const { filters: f, patch } = useCase(), [open, setOpen] = useState(false), [from, setFrom] = useState(""), [to, setTo] = useState(""), now = period(f);
  const set = (v: Record<string, string | undefined>) => { patch({ range: undefined, from: undefined, to: undefined, hour: undefined, day: undefined, ...v }); setOpen(false); };
  return (
    <Popover.Root open={open} onOpenChange={(v) => { if (v) { setFrom(field(f.from)); setTo(field(f.to, true)); } setOpen(v); }}>
      <Popover.Trigger className={button("plain", "md", cn("max-w-full font-normal", now && "border-brand/50 bg-brand-soft text-brand-ink hover:bg-brand-soft"))}><CalendarDotsIcon aria-hidden /><span className="truncate">{now || "All the time"}</span><ChevronDown aria-hidden /></Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="start" sideOffset={5} collisionPadding={8} aria-label="Time" className={cn(PANEL, "w-[21rem] max-w-[calc(100vw-1rem)]")}>
          <div className="p-1.5">
            <p className="px-3 pb-1 pt-1.5 text-sm text-ink-3">Counted from the last event of the logs</p>
            <ul className="grid grid-cols-2 gap-0.5">{[["", "All the time"], ...TIMES].map(([k, l]) => { const on = k ? f.range === k : !now; return <li key={k}><button type="button" aria-pressed={on} onClick={() => set({ range: k || undefined })} className={cn("item w-full rounded-md px-3 py-2 text-left", on ? "bg-brand-soft font-medium text-brand-ink" : "hover:bg-sunken")}>{l}</button></li>; })}</ul>
          </div>
          <form className="space-y-3 border-t p-4" onSubmit={(e) => { e.preventDefault(); set({ from: from ? `${from}:00Z` : undefined, to: to ? `${to}:59Z` : undefined }); }}>
            <Field label="From (UTC)"><Input type="datetime-local" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></Field>
            <Field label="To (UTC)"><Input type="datetime-local" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></Field>
            <div className="flex justify-end gap-2"><Button size="sm" onClick={() => setOpen(false)}>Cancel</Button><Button size="sm" look="primary" type="submit" disabled={!from && !to}>Show</Button></div>
          </form>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
