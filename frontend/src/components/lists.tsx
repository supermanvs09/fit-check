"use client";
import { SidebarSimpleIcon } from "@phosphor-icons/react";
import { Check, ChevronDown, ListFilter, Search, X } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Popover as RPopover } from "radix-ui";
import { useEffect, useRef, useState } from "react";
import { api, type Query } from "@/lib/api";
import { cn } from "@/lib/cn";
import { int, plural } from "@/lib/format";
import { useAct, useCan, useConnections, useDebounced, useFilters, useFor, useGet, useSetParams } from "@/lib/hooks";
import type { PageOf } from "@/lib/types";
import { RecordDrawer } from "./peek";
import { Badge, Button, Checkbox, Dialog, Empty, Field, IconButton, Input, Load, Pager, Panel, Select, Table } from "./ui";

/** One way to narrow a list. `key` is its name in the address, `param` the server's name for it when that differs. `many` allows several values at once, `first` says in words what is shown while nothing is chosen. */
export type Narrow = { key: string; label: string; param?: string; options: [value: string, label: string, count?: number][]; many?: boolean; first?: string; /** How many there are while nothing is chosen. */ none?: number; send?: (v: string) => Query };
export type Sort = [key: string, label: string, by: Query];

/** A list whose search, filters, order and page all live in the address. */
export function useList<T, C = Record<string, number>>(path: string | null, o: { fixed?: Query; fields?: Narrow[]; sorts?: Sort[]; size?: number; every?: number; /** How many there are of each choice, by filter and value. */ tally?: (c: C) => Record<string, Record<string, number | undefined>> } = {}) {
  const params = useSearchParams(), set = useSetParams(), fields = o.fields ?? [], query: Query = { ...o.fixed, search: params.get("q") ?? undefined, page: Number(params.get("page") ?? 1), page_size: o.size ?? 25 };
  const on = fields.filter((f) => params.get(f.key)), seen = on.filter((f) => f.options.length > 0);
  for (const f of on) Object.assign(query, f.send ? f.send(params.get(f.key)!) : { [f.param ?? f.key]: params.get(f.key)! });
  // links from a connection or from one read of it narrow a list too; the bar shows them as something to take off
  const from = LINKED.filter(([k, , paths]) => params.get(k) && paths.includes(path ?? "")).map(([k, param]) => { Object.assign(query, { [param]: params.get(k)! }); return k; });
  const sort = o.sorts?.find((s) => s[0] === params.get("sort")) ?? o.sorts?.[0];
  if (sort) Object.assign(query, sort[2]);
  const q = useGet<PageOf<T, C>>(path, query, { every: o.every });
  const counts = q.data?.counts, tally = counts && o.tally?.(counts);
  return { q, rows: q.data?.data ?? [], counts, tally, on: seen, from, fields, sorts: o.sorts, sort: sort?.[0] ?? "", params, set, filtered: seen.length > 0 || from.length > 0 || Boolean(params.get("q")), query, key: JSON.stringify(query), clear: () => set(Object.fromEntries([...seen.map((f) => [f.key, ""]), ...from.map((k) => [k, ""]), ["q", ""]])) };
}
const LINKED: [key: string, param: string, paths: string[]][] = [["connection", "connection_id", ["/identities", "/credentials", "/roles", "/resources", "/groups", "/changes", "/posture/findings", "/posture/findings/causes", "/posture/subjects"]], ["run", "sync_run_id", ["/changes"]], ["rule", "rule_id", ["/posture/findings", "/posture/findings/causes", "/posture/subjects"]]];
type List = ReturnType<typeof useList<never>>;

const chosen = (f: Narrow, v: string) => v.split(",").filter(Boolean).map((x) => f.options.find((o) => o[0] === x)?.[1] ?? x);
/** One filter as a button that says what is chosen. Pressing it opens the choices, with a search when there are many. */
function Pill({ f, value, set, className, wide }: { f: Narrow; value: string; set: (v: string) => void; className?: string; wide?: boolean }) {
  const [open, setOpen] = useState(false), [q, setQ] = useState(""), on = value ? value.split(",") : [], names = chosen(f, value), all: Narrow["options"] = f.many || !f.first ? f.options : [["", f.first, f.none], ...f.options];
  const shown = all.filter(([, l]) => l.toLowerCase().includes(q.trim().toLowerCase()));
  const pick = (v: string) => { if (f.many) set(on.includes(v) ? on.filter((x) => x !== v).join(",") : [...on, v].join(",")); else { set(value === v ? "" : v); setOpen(false); } };
  return (
    <RPopover.Root open={open} onOpenChange={(v) => { setOpen(v); setQ(""); }}>
      <RPopover.Trigger asChild>
        <button type="button" aria-label={`${f.label} ${names.length ? names.join(", ") : f.first ?? "any"}`} className={cn("btn btn-up inline-flex h-9 min-w-0 items-center gap-1.5 rounded-md border bg-surface pl-3 pr-2 font-medium shadow-btn hover:border-line-strong data-[state=open]:border-line-strong max-md:h-11", value && "border-line-strong bg-active", wide ? "w-full" : "max-w-60", className)}>
          {!wide && <span className={cn("shrink-0", value || f.first ? "font-normal text-ink-2" : "")}>{f.label}</span>}{" "}
          {(value || f.first || wide) && <span className={cn("min-w-0 truncate", wide && !value && !f.first && "font-normal text-ink-3")}>{names.length > 1 ? `${names[0]} +${names.length - 1}` : names[0] ?? f.first ?? "Any"}</span>}
          <ChevronDown aria-hidden className={cn("size-4 shrink-0 text-ink-3 transition-transform", wide && "ml-auto", open && "rotate-180")} />
        </button>
      </RPopover.Trigger>
      <RPopover.Portal>
        <RPopover.Content align="start" sideOffset={5} collisionPadding={8} className="pop-in z-[60] w-64 max-w-[calc(100vw-1rem)] rounded-lg border bg-surface shadow-pop">
          {all.length > 8 && <label className="flex items-center gap-2 border-b px-3"><Search aria-hidden className="size-4 text-ink-3" /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} aria-label={`Search in ${f.label}`} placeholder="Search" className="h-10 min-w-0 flex-1 bg-transparent outline-none max-md:text-[16px]" /></label>}
          <ul role="listbox" aria-label={f.label} aria-multiselectable={f.many || undefined} className="max-h-72 overflow-y-auto p-1.5">
            {shown.map(([v, l, n]) => { const is = v ? on.includes(v) : !value; return (
              <li key={v} role="option" aria-selected={is}><button type="button" onClick={() => pick(v)} className="item flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left hover:bg-sunken focus-visible:bg-sunken max-md:py-2.5">
                <span aria-hidden className={cn("grid size-[18px] shrink-0 place-items-center border", f.many ? "rounded-[5px]" : "rounded-full", is ? "border-brand bg-brand text-on-brand" : "border-line-strong")}>{is && <Check className="size-3" strokeWidth={3} />}</span>
                <span className="min-w-0 flex-1 truncate" title={l}>{l}</span>{n !== undefined && <span className="num text-sm text-ink-3">{int(n)}</span>}
              </button></li>); })}
            {!shown.length && <li className="px-2.5 py-4 text-center text-sm text-ink-2">Nothing found</li>}
          </ul>
          {value && <div className="border-t p-1.5"><button type="button" onClick={() => { set(""); setOpen(false); }} className="item w-full rounded-md px-2.5 py-1.5 text-left font-medium text-ink-2 hover:bg-sunken hover:text-ink">{f.first ? `Back to ${f.first.toLowerCase()}` : "Clear"}</button></div>}
        </RPopover.Content>
      </RPopover.Portal>
    </RPopover.Root>
  );
}
/** From which width on a filter has its own button in the bar. The others wait behind "All filters". */
const SHOW = ["max-md:hidden", "max-md:hidden", "max-lg:hidden", "max-xl:hidden", "max-2xl:hidden"];
const REST = ["md:hidden", "md:hidden", "md:hidden", "lg:hidden", "xl:hidden", "2xl:hidden"];

/** Search, filters and order, in one row above the list. The filters are in sight; what is chosen shows on them. */
export function FilterBar({ list: raw, placeholder, extra, className }: { list: unknown; placeholder: string; extra?: React.ReactNode; className?: string }) {
  const list = raw as List, { params, set, tally } = list, [text, setText] = useState(params.get("q") ?? ""), typed = useDebounced(text.trim(), 300), [more, setMore] = useState(false), sent = useRef(params.get("q") ?? "");
  useEffect(() => { if (typed !== sent.current) { sent.current = typed; set({ q: typed }); } }, [typed, set]);
  const shown = list.fields.filter((f) => f.options.length > 0).map((f) => (tally?.[f.key] ? { ...f, options: f.options.map(([v, l]): Narrow["options"][number] => [v, l, tally[f.key][v]]), none: tally[f.key][""] } : f)), places = useConnections().data;
  return (
    <>
      <div role="search" className={cn("mb-4 flex flex-wrap items-center gap-2", className)}>
        <Input type="search" aria-label={placeholder} placeholder={placeholder} value={text} onChange={(e) => setText(e.target.value)} className="w-full md:w-64 md:max-lg:w-52 2xl:w-80" />
        {shown.slice(0, 5).map((f, i) => <Pill key={f.key} f={f} value={params.get(f.key) ?? ""} set={(v) => set({ [f.key]: v })} className={SHOW[i]} />)}
        {shown.length > 0 && <Button onClick={() => setMore(!more)} aria-expanded={more} className={cn("max-md:h-11", REST[shown.length])}><ListFilter />{more ? "Fewer filters" : <><span className="md:hidden">Filters</span><span className="max-md:hidden">All filters</span></>}{list.on.length > 0 && <Badge tone="brand">{list.on.length}</Badge>}</Button>}
        {list.filtered && <Button look="quiet" onClick={() => { setText(""); sent.current = ""; list.clear(); }}><X />Clear</Button>}
        {list.from.map((k) => <Badge key={k}>{k === "run" ? "One read" : k === "rule" ? `Guardrail ${params.get(k)}` : places?.find((c) => c.id === params.get(k))?.display_name ?? "One connection"}<button type="button" aria-label="Take this off" onClick={() => set({ [k]: "" })} className="-mr-0.5 rounded-sm hover:bg-active"><X className="size-3.5" /></button></Badge>)}
        <span className="ml-auto flex items-center gap-2">{list.sorts && list.sorts.length > 1 && <Select aria-label="Sort by" value={list.sort} onChange={(e) => set({ sort: e.target.value === list.sorts![0][0] ? "" : e.target.value })} className="w-44">{list.sorts.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>}{extra}</span>
      </div>
      {more && (
        <div className="mb-4 grid gap-3 rounded-lg border bg-surface p-4 shadow-card sm:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))]">
          {shown.map((f) => <div key={f.key} className="min-w-0"><p aria-hidden className="mb-1.5 font-medium">{f.label}</p><Pill wide f={f} value={params.get(f.key) ?? ""} set={(v) => set({ [f.key]: v })} /></div>)}
        </div>
      )}
    </>
  );
}

type Head = React.ComponentProps<typeof Table>["head"];
/** The list itself, with ticks when something can be done to many at once, and a quick look at the end of each row. */
export function ListTable<T>({ list, id, label, head, row, look, picked, onPick, empty, name, flat, fold, top, card }: { /** Draws each entry as a card instead of a row. */ card?: (r: T) => React.ReactNode; list: ReturnType<typeof useList<T, unknown>> | unknown; id: (r: T) => string; name?: (r: T) => string; label: string; head: Head; row: (r: T) => React.ReactNode; look?: (r: T) => React.ReactNode; picked?: string[]; onPick?: (v: string[]) => void; empty: { title: string; text: React.ReactNode; icon?: React.ComponentType<{ className?: string }>; action?: React.ReactNode }; flat?: boolean; fold?: (rows: T[]) => T[]; /** Where a new page starts, when the list is not the first thing on its page. */ top?: string }) {
  const l = list as { q: { data?: PageOf<T, unknown>; error: { message: string } | null; refetch: () => unknown; isPlaceholderData?: boolean }; filtered: boolean; set: (v: Record<string, string>) => void }, ids = (l.q.data?.data ?? []).map(id);
  const ticks = picked && onPick, some = ticks ? ids.filter((x) => picked.includes(x)).length : 0;
  const body = (
    <Load q={l.q}>
      {(d) => d.data.length === 0 ? <Empty icon={empty.icon} title={l.filtered ? "Nothing matches" : empty.title} action={l.filtered ? undefined : empty.action}>{l.filtered ? "Try fewer filters or another word." : empty.text}</Empty> : (
        <>
          {card ? <ul aria-label={label} className="grid gap-4 md:grid-cols-2 xl:grid-cols-3 min-[1800px]:grid-cols-4">{d.data.map((r) => <li key={id(r)} className="min-w-0">{card(r)}</li>)}</ul> : <Table label={label} head={[...(ticks ? [{ label: <Checkbox hidden label="Select all on this page" checked={some === 0 ? false : some === ids.length ? true : "indeterminate" as const} onChange={(v) => onPick(v ? [...new Set([...picked, ...ids])] : picked.filter((x) => !ids.includes(x)))} />, className: "w-10" }] : []), ...head, ...(look ? [{ label: <span className="sr-only">Quick look</span>, className: "sticky right-0 w-12 bg-surface" }] : [])]}>
            {(fold ? fold(d.data) : d.data).map((r) => { const k = id(r), on = picked?.includes(k); return (
              <tr key={k} className={on ? "bg-soft" : "bg-surface"}>
                {ticks && <td><Checkbox hidden label={`Select ${name?.(r) ?? "this row"}`} checked={Boolean(on)} onChange={(v) => onPick(v ? [...picked, k] : picked.filter((x) => x !== k))} /></td>}
                {row(r)}
                {look && <td className="sticky right-0 bg-inherit text-right">{look(r)}</td>}
              </tr>); })}
          </Table>}
          <Pager className={card && "mt-4 border-0 px-0"} at={d.pagination} onChange={(p) => { l.set({ page: p > 1 ? String(p) : "" }); if (top) document.getElementById(top)?.scrollIntoView(); else document.getElementById("main")?.scrollTo({ top: 0 }); }} />
        </>
      )}
    </Load>
  );
  return flat || card ? body : <Panel body="p-0">{body}</Panel>;
}
/** Opens a record in a drawer beside the list, so that the place in the list is kept. */
export function Look({ id, name }: { id: string; name: string }) {
  const [open, setOpen] = useState(false);
  return <><IconButton label={`Quick look at ${name}`} onClick={() => setOpen(true)}><SidebarSimpleIcon className="!size-5 -scale-x-100" /></IconButton>{open && <RecordDrawer id={id} name={name} onClose={() => setOpen(false)} />}</>;
}
/** What can be done to the ticked rows. */
export function PickBar({ n, clear, children, label }: { n: number; clear: () => void; children: React.ReactNode; label: string }) {
  if (!n) return null;
  return <div role="region" aria-label={label} className="pop-in sticky bottom-16 z-20 mx-auto mt-4 flex w-fit max-w-full flex-wrap items-center gap-1.5 rounded-lg border bg-surface px-3 py-2 shadow-pop md:bottom-4"><b className="px-1 font-semibold">{n} selected</b>{children}<Button size="sm" look="quiet" onClick={clear}>Clear</Button></div>;
}
export const usePicked = (key: string) => useFor<string[]>(key, []);

/** Who answers for a record. Used for one and for many. */
export function OwnerDialog({ ids, now, open, onClose }: { ids: string[]; now?: { team?: string | null; contact?: string | null }; open: boolean; onClose: () => void }) {
  return <Dialog open={open} onClose={onClose} title={ids.length === 1 ? "Set the owner" : `Set the owner of ${ids.length}`} about="The person to ask when something about it has to change. It stays when the platform is read again.">{open && <OwnerForm ids={ids} now={now} onClose={onClose} />}</Dialog>;
}
function OwnerForm({ ids, now, onClose }: { ids: string[]; now?: { team?: string | null; contact?: string | null }; onClose: () => void }) {
  const teams = useFilters().data?.owner_teams ?? [], [team, setTeam] = useState(now?.team ?? ""), [contact, setContact] = useState(now?.contact ?? "");
  const save = useAct(async () => { for (const id of ids) await api.put(`/records/${id}/owner`, { owner_team: team.trim(), owner_contact: contact.trim() }); }, { done: ids.length === 1 ? "Owner saved" : `${plural(ids.length, "owner")} saved`, then: onClose });
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <Field label="Team"><Input list="teams" autoFocus required maxLength={120} value={team} onChange={(e) => setTeam(e.target.value)} /></Field><datalist id="teams">{teams.map((t) => <option key={t.type} value={t.type} />)}</datalist>
      <Field label="Contact" optional help="An email address or a channel."><Input maxLength={200} value={contact} onChange={(e) => setContact(e.target.value)} /></Field>
      <div className="flex justify-end gap-2"><Button onClick={onClose}>Cancel</Button><Button type="submit" look="primary" busy={save.isPending} disabled={!team.trim()}>Save owner</Button></div>
    </form>
  );
}
export const useCanWrite = () => useCan()("write");
