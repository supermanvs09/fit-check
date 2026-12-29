"use client";
import { ArrowRight, Check, Globe, VenetianMask, Wrench } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { plural } from "@/lib/format";
import { useGet, useNames } from "@/lib/hooks";
import type { DangerPath, PathStep } from "@/lib/types";
import { PlatformTile } from "./brand";
import { Badge, Button, Empty, LinkButton, Load, Panel } from "./ui";

const FIRST = 3;
const sentence = (t: string) => t.replace(/^./, (c) => c.toUpperCase());

/** The arrow to the next one, with how it is done: beside it where they stand in a row, next to it where they stand below each other. */
function Arrow({ how, last }: { how: string; last: boolean }) {
  return (
    <span className={cn("flex shrink-0 items-center gap-2.5 py-1 pl-[1.35rem] text-sm leading-tight @4xl:w-[6.5rem] @4xl:flex-col @4xl:justify-center @4xl:gap-1.5 @4xl:self-center @4xl:p-0 @4xl:text-center", last ? "text-bad-ink" : "text-ink-2")}>
      <span className="order-2 @4xl:order-none @4xl:px-1.5 @4xl:text-balance">{how}</span>
      <svg aria-hidden viewBox="0 0 90 10" className="hidden h-2.5 w-[5.6rem] @4xl:block"><path d="M2 5H86" stroke="currentColor" strokeWidth={1.5} /><path d="M82 1.5L86 5L82 8.5" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" /></svg>
      <svg aria-hidden viewBox="0 0 10 26" className="h-[26px] w-2.5 @4xl:hidden"><path d="M5 2V22" stroke="currentColor" strokeWidth={1.5} /><path d="M1.5 18L5 22L8.5 18" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" /></svg>
    </span>
  );
}
function Stop({ s, last }: { s: PathStep; last: boolean }) {
  const n = useNames(), Sign = s.kind === "incident" ? VenetianMask : Globe, whole = /\s/.test(s.name) ? "line-clamp-2" : "block truncate", to = s.kind === "incident" ? `/incidents/${s.id}` : s.id ? `/graph?focus=${s.id}` : "", line = s.line || n.type(s.native_type);
  return (
    <span className={cn("relative flex min-w-0 items-center gap-3 rounded-lg border bg-surface p-3 @4xl:flex-1 @4xl:basis-0", to && "item transition-colors hover:border-ink-3", last && "border-bad/60 bg-bad-soft", !s.id && !last && "border-dashed border-ink-3/70")}>
      {s.kind !== "outside" && s.kind !== "incident" ? <PlatformTile name={s.platform} type={s.native_type || undefined} className="size-8" /> : <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-[8px] bg-sunken text-ink-2"><Sign className="size-4" /></span>}
      <span className="min-w-0 flex-1 leading-snug">
        {to ? <Link href={to} title={s.name} className={cn(whole, "font-medium after:absolute after:inset-0 after:rounded-lg")}>{s.name}</Link> : <span title={s.name} className={cn(whole, "font-medium")}>{s.name}</span>}
        <span className={cn("line-clamp-2 text-sm wrap-anywhere", last ? "text-bad-ink" : "text-ink-2")}>{line}</span>
      </span>
    </span>
  );
}
function Way({ x }: { x: DangerPath }) {
  const end = x.steps.length - 1;
  return (
    <li className="@container border-t">
      <div className="flex flex-col bg-canvas px-5 py-5 @4xl:flex-row @4xl:items-stretch" role="group" aria-label={`${x.steps[0].name} to ${x.steps[end].name}`}>
        {x.steps.map((s, i) => [i > 0 && <Arrow key={`a${i}`} how={s.how} last={i === end} />, <Stop key={i} s={s} last={i === end} />])}
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 border-t px-5 py-3.5">
        <p className="min-w-0 flex-1 basis-72">{x.why}{x.incident_id && x.finding_id && <> <Link href={`/incidents/${x.incident_id}`} className="font-medium text-bad-ink hover:underline">Used in {x.incident_id}</Link></>}</p>
        {x.planned ? <Badge tone="good"><Check className="size-3.5" />A fix is on its way</Badge> : x.fix && <p className="flex items-center gap-2 text-ink-2 max-md:w-full"><Wrench aria-hidden className="size-4 shrink-0 text-ink-3" />{sentence(x.fix)}</p>}
        <LinkButton size="sm" href={x.finding_id ? `/findings/${x.finding_id}` : `/incidents/${x.incident_id}`}>{x.finding_id ? "Break this path" : "Open the incident"}<ArrowRight /></LinkButton>
      </div>
    </li>
  );
}
/** How somebody who should not gets in and the worst they reach, drawn: the first thing on the access graph. */
export function Paths() {
  const q = useGet<{ data: DangerPath[] }>("/graph/paths"), [all, setAll] = useState(false), n = q.data?.data.length ?? 0;
  return (
    <Panel title="Most dangerous paths" about="From a way in, over the identity it opens, to the worst it reaches" className="mt-5" body="p-0" actions={n > FIRST && <Button size="sm" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${n}`}</Button>}>
      <Load q={q}>{(d) => !d.data.length ? <Empty title="No dangerous path" icon={Check}>No open finding or incident leads to anything sensitive.</Empty> : <ol aria-label={plural(d.data.length, "path")}>{d.data.slice(0, all ? undefined : FIRST).map((x) => <Way key={x.id} x={x} />)}</ol>}</Load>
    </Panel>
  );
}
