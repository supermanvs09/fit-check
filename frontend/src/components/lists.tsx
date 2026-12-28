"use client";
import { SidebarSimpleIcon } from "@phosphor-icons/react";
import { Filter, X } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, type Query } from "@/lib/api";
import { cn } from "@/lib/cn";
import { plural } from "@/lib/format";
import { useAct, useCan, useConnections, useDebounced, useFilters, useFor, useGet, useSetParams } from "@/lib/hooks";
import type { PageOf } from "@/lib/types";
import { RecordDrawer } from "./peek";
import { Badge, Button, Checkbox, Dialog, Empty, Field, IconButton, Input, Load, Pager, Panel, Select, Table } from "./ui";

/** One way to narrow a list. `key` is its name in the address, `param` the server's name for it when that differs. */
export type Narrow = { key: string; label: string; param?: string; options: [value: string, label: string][]; send?: (v: string) => Query };
export type Sort = [key: string, label: string, by: Query];

/** A list whose search, filters, order and page all live in the address. */
export function useList<T, C = Record<string, number>>(path: string | null, o: { fixed?: Query; fields?: Narrow[]; sorts?: Sort[]; size?: number; every?: number } = {}) {
  const params = useSearchParams(), set = useSetParams(), fields = o.fields ?? [], query: Query = { ...o.fixed, search: params.get("q") ?? undefined, page: Number(params.get("page") ?? 1), page_size: o.size ?? 25 };
  const on = fields.filter((f) => params.get(f.key)), seen = on.filter((f) => f.options.length > 0);
  for (const f of on) Object.assign(query, f.send ? f.send(params.get(f.key)!) : { [f.param ?? f.key]: params.get(f.key)! });
  // links from a connection or from one read of it narrow a list too; the bar shows them as something to take off
  const from = LINKED.filter(([k, , paths]) => params.get(k) && paths.includes(path ?? "")).map(([k, param]) => { Object.assign(query, { [param]: params.get(k)! }); return k; });
  const sort = o.sorts?.find((s) => s[0] === params.get("sort")) ?? o.sorts?.[0];
  if (sort) Object.assign(query, sort[2]);
  const q = useGet<PageOf<T, C>>(path, query, { every: o.every });
  return { q, rows: q.data?.data ?? [], counts: q.data?.counts, on: seen, from, fields, sorts: o.sorts, sort: sort?.[0] ?? "", params, set, filtered: seen.length > 0 || from.length > 0 || Boolean(params.get("q")), key: JSON.stringify(query), clear: () => set(Object.fromEntries([...seen.map((f) => [f.key, ""]), ...from.map((k) => [k, ""]), ["q", ""]])) };
}
const LINKED: [key: string, param: string, paths: string[]][] = [["connection", "connection_id", ["/identities", "/credentials", "/roles", "/resources", "/groups", "/changes", "/posture/findings", "/posture/subjects"]], ["run", "sync_run_id", ["/changes"]], ["rule", "rule_id", ["/posture/findings", "/posture/subjects"]]];
type List = ReturnType<typeof useList<never>>;

/** Search, filters and order, in one row above the list. */
export function FilterBar({ list: raw, placeholder, extra, className }: { list: unknown; placeholder: string; extra?: React.ReactNode; className?: string }) {
  const list = raw as List, { params, set } = list, [text, setText] = useState(params.get("q") ?? ""), typed = useDebounced(text.trim(), 300), [more, setMore] = useState(false), sent = useRef(params.get("q") ?? "");
  useEffect(() => { if (typed !== sent.current) { sent.current = typed; set({ q: typed }); } }, [typed, set]);
  const shown = list.fields.filter((f) => f.options.length > 0), places = useConnections().data;
  return (
    <>
      <div className={cn("my-4 flex flex-wrap items-center gap-2", className)}>
        <Input type="search" aria-label={placeholder} placeholder={placeholder} value={text} onChange={(e) => setText(e.target.value)} className="w-full sm:w-80 sm:min-w-44 sm:shrink md:max-lg:w-60" />
        {shown.length > 0 && <Button onClick={() => setMore(!more)} aria-expanded={more}><Filter />Filter{list.on.length > 0 && <Badge tone="brand">{list.on.length}</Badge>}</Button>}
        {list.filtered && <Button look="quiet" onClick={() => { setText(""); sent.current = ""; list.clear(); }}><X />Clear</Button>}
        {list.from.map((k) => <Badge key={k}>{k === "run" ? "One read" : k === "rule" ? `Control ${params.get(k)}` : places?.find((c) => c.id === params.get(k))?.display_name ?? "One connection"}<button type="button" aria-label="Take this off" onClick={() => set({ [k]: "" })} className="-mr-0.5 rounded-sm hover:bg-active"><X className="size-3.5" /></button></Badge>)}
        <span className="ml-auto flex items-center gap-2">{list.sorts && list.sorts.length > 1 && <Select aria-label="Sort by" value={list.sort} onChange={(e) => set({ sort: e.target.value === list.sorts![0][0] ? "" : e.target.value })} className="w-48 md:max-lg:w-44">{list.sorts.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>}{extra}</span>
      </div>
      {more && (
        <div className="mb-4 grid gap-3 rounded-lg border bg-surface p-4 shadow-card sm:grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))]">
          {shown.map((f) => <Field key={f.key} label={f.label}><Select value={params.get(f.key) ?? ""} onChange={(e) => set({ [f.key]: e.target.value })}><option value="">Any</option>{f.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>)}
        </div>
      )}
    </>
  );
}

type Head = React.ComponentProps<typeof Table>["head"];
/** The list itself, with ticks when something can be done to many at once, and a quick look at the end of each row. */
export function ListTable<T>({ list, id, label, head, row, look, picked, onPick, empty, name, flat, fold, top }: { list: ReturnType<typeof useList<T, unknown>> | unknown; id: (r: T) => string; name?: (r: T) => string; label: string; head: Head; row: (r: T) => React.ReactNode; look?: (r: T) => React.ReactNode; picked?: string[]; onPick?: (v: string[]) => void; empty: { title: string; text: React.ReactNode; icon?: React.ComponentType<{ className?: string }>; action?: React.ReactNode }; flat?: boolean; fold?: (rows: T[]) => T[]; /** Where a new page starts, when the list is not the first thing on its page. */ top?: string }) {
  const l = list as { q: { data?: PageOf<T, unknown>; error: { message: string } | null; refetch: () => unknown; isPlaceholderData?: boolean }; filtered: boolean; set: (v: Record<string, string>) => void }, ids = (l.q.data?.data ?? []).map(id);
  const ticks = picked && onPick, some = ticks ? ids.filter((x) => picked.includes(x)).length : 0;
  const body = (
    <Load q={l.q}>
      {(d) => d.data.length === 0 ? <Empty icon={empty.icon} title={l.filtered ? "Nothing matches" : empty.title} action={l.filtered ? undefined : empty.action}>{l.filtered ? "Try fewer filters or another word." : empty.text}</Empty> : (
        <>
          <Table label={label} head={[...(ticks ? [{ label: <Checkbox hidden label="Select all on this page" checked={some === 0 ? false : some === ids.length ? true : "indeterminate" as const} onChange={(v) => onPick(v ? [...new Set([...picked, ...ids])] : picked.filter((x) => !ids.includes(x)))} />, className: "w-10" }] : []), ...head, ...(look ? [{ label: <span className="sr-only">Quick look</span>, className: "sticky right-0 w-12 bg-surface" }] : [])]}>
            {(fold ? fold(d.data) : d.data).map((r) => { const k = id(r), on = picked?.includes(k); return (
              <tr key={k} className={on ? "bg-soft" : "bg-surface"}>
                {ticks && <td><Checkbox hidden label={`Select ${name?.(r) ?? "this row"}`} checked={Boolean(on)} onChange={(v) => onPick(v ? [...picked, k] : picked.filter((x) => x !== k))} /></td>}
                {row(r)}
                {look && <td className="sticky right-0 bg-inherit text-right">{look(r)}</td>}
              </tr>); })}
          </Table>
          <Pager at={d.pagination} onChange={(p) => { l.set({ page: p > 1 ? String(p) : "" }); if (top) document.getElementById(top)?.scrollIntoView(); else document.getElementById("main")?.scrollTo({ top: 0 }); }} />
        </>
      )}
    </Load>
  );
  return flat ? body : <Panel body="p-0">{body}</Panel>;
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
