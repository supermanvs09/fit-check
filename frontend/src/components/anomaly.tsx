"use client";
import { ChartLineUpIcon, ClockIcon, DatabaseIcon, GlobeHemisphereWestIcon, LightningIcon, PulseIcon, WifiHighIcon } from "@phosphor-icons/react";
import { Check, OctagonAlert, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";
import { ago, dateTime, plural, country } from "@/lib/format";
import { useAct, useCan } from "@/lib/hooks";
import type { Anomaly } from "@/lib/types";
import { PlatformTile } from "./brand";
import { Severity, Status, usePerson } from "./labels";
import { Button, Dialog, Field, Textarea, Tile } from "./ui";

/** One sign for each way in which something can be unusual. */
const ODD: Record<string, [icon: typeof PulseIcon, hue: number]> = { new_action: [LightningIcon, 262], new_network: [WifiHighIcon, 185], new_country: [GlobeHemisphereWestIcon, 145], unusual_hour: [ClockIcon, 62], volume: [ChartLineUpIcon, 25], new_resource: [DatabaseIcon, 300] };
export const ODD_KINDS: [string, string][] = [["new_action", "New action"], ["new_network", "New network"], ["new_country", "New country"], ["unusual_hour", "Unusual hour"], ["volume", "Far more than usual"], ["new_resource", "New resource"]];
/** Countries are kept as codes and read as names. */
export const land = (a: { kind: string }, text?: string | null) => (a.kind === "new_country" ? text?.replace(/\b[A-Z]{2}\b/g, (c) => country(c)) : text);
/** What happened, without the name, for where the name stands above the list. */
export const bare = (a: Anomaly) => (a.principal_name && a.title.startsWith(`${a.principal_name} `) ? a.title.slice(a.principal_name.length + 1).replace(/^./, (c) => c.toUpperCase()) : a.title);
/** Whether something unusual was fine. The answer is learned: what is expected is not reported again. */
export function useDecide(then?: () => void) { return useAct((v: { ids: string[]; action: "expected" | "suspicious" | "new"; note?: string }) => api.post("/anomalies/actions", v), { done: (_, v) => ({ expected: "Expected. It is not reported again.", suspicious: "Marked as suspicious", new: "Back to undecided" })[v.action], then }); }
export function AnomalyList({ items, who }: { items: Anomaly[]; who?: boolean }) {
  const can = useCan()("write"), decide = useDecide(), person = usePerson(), [ask, setAsk] = useState<Anomaly | null>(null), [note, setNote] = useState("");
  return (
    <>
      <ul className="divide-y">
        {items.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center gap-x-4 gap-y-2.5 py-4 first:pt-0 last:pb-0">
            {who ? <PlatformTile name={a.platform} type={a.type} tip /> : <Tile icon={ODD[a.kind]?.[0] ?? PulseIcon} hue={ODD[a.kind]?.[1] ?? 232} />}
            <div className="min-w-0 flex-1 basis-52">
              <p className="font-medium">{who && a.principal_name ? <Link href={`/genome/${a.principal_id}`} className="hover:underline">{a.title}</Link> : bare(a)}</p>
              <p className="break-words"><span className="rounded-sm bg-sunken px-1.5 py-0.5 text-sm">{land(a, a.observed)}</span> <span className="text-sm text-ink-2">{land(a, a.expected)}</span></p>
              <p className="mt-1 text-sm text-ink-3" title={dateTime(a.last_at)}>{plural(a.event_count, "call")}, last {ago(a.last_at)}{a.decided_by && `, decided by ${person(a.decided_by)}`}{a.note && `: ${a.note}`}</p>
            </div>
            <Severity value={a.severity} className="w-24" />
            {a.status !== "new" && <Status value={a.status} />}
            {can && (a.status === "new" ? <span className="flex gap-2"><Button size="sm" onClick={() => decide.mutate({ ids: [a.id], action: "expected" })}><Check />Expected</Button><Button size="sm" onClick={() => { setNote(""); setAsk(a); }}><OctagonAlert />Suspicious</Button></span> : <Button size="sm" look="quiet" onClick={() => decide.mutate({ ids: [a.id], action: "new" })}><RotateCcw />Undo</Button>)}
          </li>
        ))}
      </ul>
      {ask && (
        <Dialog open onClose={() => setAsk(null)} title="Mark as suspicious" about={ask.title} footer={<><Button onClick={() => setAsk(null)}>Cancel</Button><Button look="primary" busy={decide.isPending} onClick={() => decide.mutate({ ids: [ask.id], action: "suspicious", note }, { onSuccess: () => setAsk(null) })}>Mark as suspicious</Button></>}>
          <Field label="What makes it suspicious" optional><Textarea rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <p className="mt-3 text-sm text-ink-2">To look into it with others, <Link href={`/investigations?new=${ask.principal_id}`} className="underline">open an investigation</Link>.</p>
        </Dialog>
      )}
    </>
  );
}
