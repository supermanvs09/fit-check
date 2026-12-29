"use client";
import { ChartLineUpIcon, ClockIcon, DatabaseIcon, DesktopIcon, GlobeHemisphereWestIcon, KeyIcon, LightningIcon, PulseIcon, SquaresFourIcon, WifiHighIcon, XCircleIcon } from "@phosphor-icons/react";
import { RotateCcw } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { ago, country, dateTime, int, plural } from "@/lib/format";
import { useAct, useCan } from "@/lib/hooks";
import type { Anomaly } from "@/lib/types";
import { Severity, SEVS, Status, usePerson } from "./labels";
import { Button, Dialog, Field, Textarea, Tile } from "./ui";

/** One sign for each way in which something can be unusual. */
const ODD: Record<string, [icon: typeof PulseIcon, hue: number]> = { new_app: [SquaresFourIcon, 262], new_action: [LightningIcon, 262], new_network: [WifiHighIcon, 185], new_country: [GlobeHemisphereWestIcon, 145], new_device: [DesktopIcon, 220], new_method: [KeyIcon, 340], unusual_hour: [ClockIcon, 62], volume: [ChartLineUpIcon, 25], errors: [XCircleIcon, 25], new_resource: [DatabaseIcon, 300] };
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

/** The hours of a day in a row: the darker, the more it usually does. The hour that did not fit is pointed at. */
function Hours({ hours, odd }: { hours: number[]; odd: number[] }) {
  const top = Math.max(1, ...hours.filter((_, i) => !odd.includes(i)));
  return (
    <figure>
      <div role="img" aria-label={`Usually active at ${hours.flatMap((n, i) => (n && !odd.includes(i) ? [`${String(i).padStart(2, "0")}:00`] : [])).join(", ") || "no fixed hours"}; this time at ${odd.map((h) => `${String(h).padStart(2, "0")}:00`).join(", ")}`} className="grid grid-cols-[repeat(24,minmax(0,1fr))] gap-[2px]">
        {hours.map((n, i) => <span key={i} className={cn("h-7 rounded-[3px]", odd.includes(i) ? "bg-bad" : !n && "bg-sunken")} style={!odd.includes(i) && n ? { background: `color-mix(in srgb, var(--series-1) ${Math.round(25 + (n / top) * 75)}%, var(--surface))` } : undefined} />)}
      </div>
      <figcaption className="num mt-1.5 flex justify-between text-xs text-ink-2"><span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>24:00</span></figcaption>
    </figure>
  );
}
const much = (u: NonNullable<Anomaly["usual"]>[number]) => (u.days !== undefined ? plural(u.days, "day") : u.share !== undefined ? `${u.share < 0.001 ? "<0.1" : Math.round(u.share * 1000) / 10}%` : "");
/** What it usually does, as short rows. What is odd itself is not part of what is usual. */
function Usual({ a, odd }: { a: Anomaly; odd: Set<string> }) {
  const list = (a.usual ?? []).filter((u) => !odd.has(u.name));
  if (!list.length) return <p className="text-ink-2">{land(a, a.expected) || "Nothing learned yet"}</p>;
  return <ul className="-my-1 divide-y">{list.slice(0, 4).map((u) => <li key={u.name} className="flex items-baseline justify-between gap-4 py-1.5"><span className="min-w-0 truncate" title={land(a, u.name) ?? u.name}>{land(a, u.name)}</span><span className="num shrink-0 text-sm text-ink-2">{much(u)}</span></li>)}{list.length > 4 && <li className="py-1.5 text-sm text-ink-2">and {list.length - 4} more</li>}</ul>;
}
const MANY: Record<string, string> = { new_app: "new apps", new_action: "new actions", new_resource: "new resources", new_network: "new networks", new_country: "new countries", new_device: "new devices", new_method: "new ways to sign in", unusual_hour: "unusual hours", volume: "days with far more than usual", errors: "new failures" };
const number = (t: string) => Number(/\d[\d,.]*/.exec(t)?.[0].replace(/,/g, "") ?? 0);
/** Things of one kind that did not fit, in a frame of their own: what it usually does on the left, what it did this time on the right, each with its decision. */
function OddCard({ items, odd, decide, ask }: { items: Anomaly[]; odd: Set<string>; decide?: (v: { ids: string[]; action: "expected" | "new" }) => void; ask: (a: Anomaly) => void }) {
  const person = usePerson(), a = items[0], [Sign, hue] = ODD[a.kind] ?? [PulseIcon, 232], hour = (x: Anomaly) => { const m = x.by_hour && /\b(\d\d):00/.exec(x.observed); return m ? Number(m[1]) : -1; }, at = items.map(hour).filter((h) => h >= 0);
  return (
    <article aria-label={kindOf(a.kind)} className="overflow-hidden rounded-lg border bg-surface">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b bg-soft px-4 py-3 sm:px-5">
        <Tile icon={Sign} hue={hue} className="size-8" />
        <div className="min-w-0 flex-1 basis-40"><h3 className="font-semibold">{items.length > 1 ? `${items.length} ${MANY[a.kind] ?? "new things"}` : kindOf(a.kind)}</h3>{a.rule_about && <p className="text-sm text-ink-2">{a.rule_about}</p>}</div>
        <Severity value={SEVS.find((s) => items.some((x) => x.severity === s)) ?? a.severity} />
      </header>
      <div className="grid sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="px-4 py-4 max-sm:border-b sm:border-r sm:px-5"><h4 className="mb-2.5 text-sm text-ink-2">Usually</h4>{at.length ? <><Hours hours={a.by_hour!} odd={at} />{(a.usual?.length ?? 0) > 0 && <p className="mt-2 text-sm text-ink-2">{a.usual![0].name}</p>}</> : <Usual a={a} odd={odd} />}</div>
        <div className="px-4 pt-4 sm:px-5"><h4 className="mb-1 text-sm text-ink-2">This time</h4>
          <ul className="divide-y">{items.map((x) => { const times = x.kind === "volume" && number(x.expected) ? Math.round(number(x.observed) / number(x.expected)) : 0; return (
            <li key={x.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 pb-4 pt-2 [&+&]:pt-3.5">
              <div className="min-w-0 flex-1 basis-32"><p className={cn("wrap-anywhere font-medium", x.status === "expected" || x.status === "closed" ? "text-ink" : "text-bad-ink")}>{land(x, x.observed)}</p>
                <p className="text-sm text-ink-2">{x.kind === "volume" ? times > 1 && `${int(times)} times as much, ` : x.event_count > 0 && `${plural(x.event_count, x.source === "monitor" ? "sign-in" : "call")}, `}<time dateTime={x.last_at} title={dateTime(x.last_at)}>{ago(x.last_at)}</time></p>
                {x.status !== "new" && <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-2"><Status value={x.status} />{[x.decided_by && `${person(x.decided_by)}${x.decided_at ? `, ${ago(x.decided_at)}` : ""}`, x.note].filter(Boolean).join(": ")}</p>}</div>
              {decide && (x.status === "new" ? <span className="flex gap-2"><Button size="sm" onClick={() => decide({ ids: [x.id], action: "expected" })}>Expected</Button><Button size="sm" onClick={() => ask(x)}>Suspicious</Button></span> : x.status !== "closed" && <Button size="sm" look="quiet" onClick={() => decide({ ids: [x.id], action: "new" })}><RotateCcw />Undo</Button>)}
            </li>); })}</ul>
        </div>
      </div>
    </article>
  );
}
/** Everything about one identity that did not fit, one frame for each kind: first what waits for a decision, then what is decided. */
export function OddCards({ items, trial, className }: { items: Anomaly[]; trial?: boolean; className?: string }) {
  const can = useCan()("write"), decide = useDecide(), [ask, setAsk] = useState<Anomaly | null>(null), [note, setNote] = useState("");
  const cards = (list: Anomaly[]) => [...new Set(list.map((a) => a.kind))].map((k) => <OddCard key={k} items={list.filter((a) => a.kind === k)} odd={new Set(items.filter((a) => a.kind === k).map((a) => a.observed))} decide={can && !trial ? decide.mutate : undefined} ask={(x) => { setNote(""); setAsk(x); }} />), wait = items.filter((a) => a.status === "new"), done = items.filter((a) => a.status !== "new");
  return (
    <div className={cn("space-y-4", className)}>
      {cards(wait)}
      {done.length > 0 && <>{wait.length > 0 && <h3 className="pt-3 font-medium">Decided already</h3>}{cards(done)}</>}
      {ask && (
        <Dialog open onClose={() => setAsk(null)} title="Mark as suspicious" about={ask.title} footer={<><Button onClick={() => setAsk(null)}>Cancel</Button><Button look="primary" busy={decide.isPending} onClick={() => decide.mutate({ ids: [ask.id], action: "suspicious", note }, { onSuccess: () => setAsk(null) })}>Mark as suspicious</Button></>}>
          <Field label="What makes it suspicious" optional><Textarea rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <p className="mt-3 text-sm text-ink-2">To look into it with others, <Link href={`/investigations?new=${ask.principal_id}`} className="underline">open an investigation</Link>.</p>
        </Dialog>
      )}
    </div>
  );
}
