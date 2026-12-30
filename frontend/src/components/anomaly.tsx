"use client";
import { ChartLineUpIcon, ClockIcon, DatabaseIcon, DesktopIcon, GlobeHemisphereWestIcon, KeyIcon, LightningIcon, PulseIcon, SquaresFourIcon, WifiHighIcon, XCircleIcon } from "@phosphor-icons/react";
import { Check, OctagonAlert, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { ago, country, dateTime, int, plural } from "@/lib/format";
import { useAct, useCan } from "@/lib/hooks";
import type { Anomaly } from "@/lib/types";
import { Severity, SEVS, Status, usePerson } from "./labels";
import { PickBar } from "./lists";
import { Button, Checkbox, Dialog, Field, Textarea } from "./ui";

/** One sign for each way in which something can be unusual. */
const ODD: Record<string, typeof PulseIcon> = { new_app: SquaresFourIcon, new_action: LightningIcon, new_network: WifiHighIcon, new_country: GlobeHemisphereWestIcon, new_device: DesktopIcon, new_method: KeyIcon, unusual_hour: ClockIcon, volume: ChartLineUpIcon, errors: XCircleIcon, new_resource: DatabaseIcon };
export const signOf = (k: string) => ODD[k] ?? PulseIcon;
export const ODD_KINDS: [string, string][] = [["new_app", "New app"], ["new_action", "New action"], ["new_resource", "New resource"], ["new_network", "New network"], ["new_country", "New country"], ["new_device", "New device"], ["new_method", "New way to sign in"], ["unusual_hour", "Unusual hour"], ["volume", "Far more than usual"], ["errors", "New failure"]];
const KIND = Object.fromEntries(ODD_KINDS);
export const kindOf = (k: string) => KIND[k] ?? "Something new";
/** Countries are kept as codes and read as names. */
export const land = (a: { kind: string }, text?: string | null) => (a.kind === "new_country" ? text?.replace(/\b[A-Z]{2}\b/g, (c) => country(c)) : text);
/** What happened, without the name, for where the name stands above the list. */
export function bare(a: Anomaly) {
  const who = [a.principal_name, a.title.split(" ")[0].includes("@") ? a.title.split(" ")[0] : ""].find((n) => n && a.title.startsWith(`${n} `));
  return who ? a.title.slice(who.length + 1).replace(/^./, (c) => c.toUpperCase()) : a.title;
}
/** Whether something unusual was fine. The answer is kept: what is expected is not reported again. */
export function useDecide(then?: () => void) { return useAct((v: { ids: string[]; action: "expected" | "suspicious" | "new"; note?: string }) => api.post("/anomalies/actions", v), { done: (_, v) => ({ expected: "Expected. It is not reported again.", suspicious: "Marked as suspicious", new: "Back to undecided" })[v.action], then }); }


const number = (t: string) => Number(/\d[\d,.]*/.exec(t)?.[0].replace(/,/g, "") ?? 0);
/** How many times as much as on a normal day. */
export const factor = (a: { kind: string; observed: string; expected: string }) => (a.kind === "volume" && number(a.expected) ? Math.round(number(a.observed) / number(a.expected)) : 0);
/** What was seen, without the words around it. */
export const seen = (a: { kind: string; observed: string }) => land(a, a.observed)!.replace(/^Active at /, "").replace(/(:00)$/, (t) => (a.kind === "unusual_hour" ? `${t} UTC` : t));
const much = (u: NonNullable<Anomaly["usual"]>[number]) => (u.days !== undefined ? plural(u.days, "day") : u.share !== undefined ? `${u.share < 0.001 ? "<0.1" : Math.round(u.share * 1000) / 10}%` : "");
/** What stands beside what was seen: how it was before. */
function Normal({ a, odd }: { a: Anomaly; odd: Set<string> }) {
  const list = (a.usual ?? []).filter((u) => !odd.has(u.name)), rest = list.length - 2, name = (x: string) => land(a, x) ?? x;
  if (!list.length) return <span className="text-ink-2">{a.kind === "unusual_hour" ? "Never active at this hour" : land(a, a.expected) || "Nothing learned yet"}</span>;
  return <><span className="block space-y-0.5">{list.slice(0, 2).map((u) => <span key={u.name} className="flex items-baseline gap-3"><span className="min-w-0 truncate" title={name(u.name)}>{name(u.name)}</span><span className="num shrink-0 text-sm text-ink-3 @3xl:hidden @5xl:inline">{much(u)}</span></span>)}</span>{rest > 0 && <span className="block text-sm text-ink-2" title={list.slice(2).map((u) => name(u.name)).join(", ")}>and {rest} more</span>}</>;
}
const GRID = "@3xl:grid @3xl:grid-cols-[minmax(9rem,1fr)_minmax(0,1.6fr)_minmax(0,1.4fr)_6.5rem_5.5rem_auto] @3xl:items-start @3xl:gap-x-5";
/**
 * Everything that did not fit, one line each, so that the eye can go down a column: what kind of thing, what was seen,
 * how it was before, how often and how serious. In a narrow place the columns stand under each other.
 */
export function Evidence({ items, trial, className }: { items: Anomaly[]; trial?: boolean; className?: string }) {
  const can = useCan()("write") && !trial, person = usePerson(), [picked, setPicked] = useState<string[]>([]), [ask, setAsk] = useState<string[] | null>(null), [note, setNote] = useState(""), decide = useDecide(() => setPicked([]));
  const rank = (a: Anomaly) => (a.status === "new" ? 0 : 100) + SEVS.indexOf(a.severity as (typeof SEVS)[number]) * 10, kinds = [...new Set([...items].sort((x, y) => rank(x) - rank(y)).map((a) => (a.status === "new" ? "" : "-") + a.kind))];
  const rows = kinds.flatMap((k) => items.filter((a) => (a.status === "new" ? "" : "-") + a.kind === k).sort((x, y) => rank(x) - rank(y)).map((a, i) => ({ a, first: !i }))), open = items.filter((a) => a.status === "new"), many = can && open.length > 1, firstDone = rows.findIndex((r) => r.a.status !== "new");
  return (
    <div className={cn("@container", className)}>
      <div role="table" aria-label="What did not fit">
        <div role="row" className={cn("relative hidden border-b bg-soft px-5 py-2.5 text-sm text-ink-2", GRID, many && "@3xl:pl-14")}>{many && <span role="columnheader" className="absolute"><span className="sr-only">Select</span></span>}{["Signal", "This time", "Normal", "How often", "Severity"].map((h) => <span role="columnheader" key={h}>{h}</span>)}<span role="columnheader" className={cn(can && "@3xl:w-[12.5rem]")}><span className="sr-only">Decision</span></span></div>
        {rows.map(({ a, first }, i) => { const Sign = signOf(a.kind), times = factor(a), on = picked.includes(a.id), done = a.status !== "new"; return (
          <div role="row" key={a.id} className={cn("relative border-b px-5 py-4 transition-colors last:border-b-0", GRID, many && "pl-14", on ? "bg-brand-soft" : done && "bg-soft/60", i === firstDone && i > 0 && "border-t border-t-line-strong")}>
            {many && <span role="cell" className="absolute left-5 top-[1.125rem]">{!done && <Checkbox hidden label={`Select ${kindOf(a.kind)}: ${seen(a)}`} checked={on} onChange={(v) => setPicked(v ? [...picked, a.id] : picked.filter((x) => x !== a.id))} />}</span>}
            <div role="cell" className={cn("flex min-w-0 items-center gap-2.5 text-ink-2", !first && "@3xl:invisible")}><Sign aria-hidden className="size-[18px] shrink-0" /><span className="min-w-0">{kindOf(a.kind)}</span><span className="ml-auto @3xl:hidden"><Severity value={a.severity} /></span></div>
            <div role="cell" className="min-w-0 max-@3xl:mt-2"><p className={cn("wrap-anywhere font-medium", !done && "text-bad-ink")}>{seen(a)}</p><p className="text-sm text-ink-2">{times > 1 ? `${int(times)} times as much as normal` : a.kind === "unusual_hour" ? "Never active then" : a.kind === "volume" ? "" : "Never seen before"}</p>{a.rule_about && <p className="sr-only">{a.rule_about}</p>}</div>
            <div role="cell" className={cn("min-w-0 max-@3xl:mt-2.5", !first && "@3xl:invisible @3xl:h-0")}><span className="block text-sm text-ink-3 @3xl:hidden">Normal</span><Normal a={a} odd={new Set(items.filter((x) => x.kind === a.kind).map((x) => x.observed))} /></div>
            <div role="cell" className="min-w-0 max-@3xl:mt-2.5 max-@3xl:flex max-@3xl:gap-2"><p>{a.event_count > 0 ? plural(a.event_count, a.source === "monitor" ? "sign-in" : "call") : "–"}</p><p className="text-sm text-ink-2 max-@3xl:self-center"><time dateTime={a.last_at} title={dateTime(a.last_at)}>{ago(a.last_at)}</time></p></div>
            <div role="cell" className="max-@3xl:hidden"><Severity value={a.severity} /></div>
            <div role="cell" className={cn("max-@3xl:mt-3 max-@3xl:empty:hidden", can && "@3xl:w-[12.5rem]")}>
              {!done ? can && <span className="flex gap-2 @3xl:-my-1 @3xl:justify-end"><Button size="sm" disabled={decide.isPending} onClick={() => decide.mutate({ ids: [a.id], action: "expected" })}><Check />Expected</Button><Button size="sm" onClick={() => { setNote(""); setAsk([a.id]); }}>Suspicious</Button></span> : (
                <div className="@3xl:text-right"><span className="flex items-center gap-2 @3xl:justify-end"><Status value={a.status} />{can && a.status !== "closed" && <Button size="sm" look="quiet" className="@3xl:-my-1 @3xl:-mr-2" onClick={() => decide.mutate({ ids: [a.id], action: "new" })}><RotateCcw />Undo</Button>}</span>{(a.decided_by || a.note) && <p className="mt-0.5 text-sm text-ink-2 wrap-anywhere">{[a.decided_by && person(a.decided_by), a.note].filter(Boolean).join(": ")}</p>}</div>)}
            </div>
          </div>); })}
      </div>
      <PickBar n={picked.length} clear={() => setPicked([])} label="With the chosen signals"><Button size="sm" look="primary" busy={decide.isPending} onClick={() => decide.mutate({ ids: picked, action: "expected" })}><Check />Expected</Button><Button size="sm" look="quiet" onClick={() => { setNote(""); setAsk(picked); }}><OctagonAlert />Suspicious</Button></PickBar>
      {ask && (
        <Dialog open onClose={() => setAsk(null)} title={ask.length > 1 ? `Mark ${ask.length} signals as suspicious` : "Mark as suspicious"} about={ask.length > 1 ? undefined : items.find((a) => a.id === ask[0])?.title} footer={<><Button onClick={() => setAsk(null)}>Cancel</Button><Button look="primary" busy={decide.isPending} onClick={() => decide.mutate({ ids: ask, action: "suspicious", note }, { onSuccess: () => setAsk(null) })}>Mark as suspicious</Button></>}>
          <Field label="What makes it suspicious" optional><Textarea rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <p className="mt-3 text-sm text-ink-2">To look closer, open <Link href={`/activity?identity=${items[0]?.principal_id}`} className="underline">everything it did</Link>.</p>
        </Dialog>
      )}
    </div>
  );
}
