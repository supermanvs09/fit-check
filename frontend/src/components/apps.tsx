"use client";
import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { int, plural } from "@/lib/format";
import { useNames, useScope } from "@/lib/hooks";
import type { Home } from "@/lib/types";
import { PlatformTile } from "./brand";
import { Shape } from "./charts";
import { Score, SEVS } from "./labels";
import { Button, LinkButton, Panel } from "./ui";

type App = Home["apps"][number];
const GRID = "@min-[50rem]:grid-cols-[minmax(9rem,1.5fr)_repeat(3,minmax(4.75rem,0.6fr))_minmax(9rem,1.1fr)_minmax(5rem,8rem)_4rem]";
/** How bad the open findings of one platform are, worst first. */
const Bad = ({ a }: { a: App }) => {
  const some = SEVS.filter((s) => a.open[s]);
  return some.length ? <span className="flex flex-wrap gap-x-3 gap-y-1">{some.map((s) => <span key={s} className="num inline-flex items-center gap-1.5" title={`${int(a.open[s])} ${s}`}><span aria-hidden className="size-2 rounded-full" style={{ background: `var(--sev-${s})` }} />{int(a.open[s])}<span className="sr-only"> {s}</span></span>)}</span> : <span className="text-ink-3">None</span>;
};
const Cell = ({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) => <span className={cn("min-w-0", className)}><span className="block text-xs text-ink-3 @min-[50rem]:sr-only">{label}</span>{children}</span>;

/** All connected platforms side by side. Pressing one shows only that platform, on this page and on every other. */
export function Apps({ items }: { items: App[] }) {
  const n = useNames(), scope = useScope(), [all, setAll] = useState(false), shown = all ? items : items.slice(0, 6);
  return (
    <Panel title="Your platforms" about="Side by side, the weakest first. Press one to see only that platform." actions={<LinkButton size="sm" look="quiet" href="/integrations">Integrations</LinkButton>} body="p-0"><div className="@container">
      <div aria-hidden className={cn("hidden gap-4 border-y bg-soft px-6 py-2.5 text-sm text-ink-2 @min-[50rem]:grid", GRID)}><span>Platform</span><span>Identities</span><span>Administrators</span><span>No owner</span><span>Open findings</span><span>Calls, 14 days</span><span className="text-right">Score</span></div>
      <ul className="divide-y @max-[50rem]:border-t">
        {shown.map((a) => { const calls = a.calls.reduce((x, y) => x + y, 0); return (
          <li key={a.platform}><button type="button" disabled={scope.busy} onClick={() => { scope.set({ platforms: [a.platform] }); scrollTo({ top: 0 }); }} title={`Show only ${n.platform(a.platform)}`} className={cn("pick group grid w-full grid-cols-3 items-center gap-x-4 gap-y-3 px-5 py-3.5 text-left md:px-6", GRID)}>
            <span className="flex min-w-0 items-center gap-3 @max-[50rem]:col-span-2"><PlatformTile name={a.platform} /><span className="min-w-0"><span className="block truncate font-medium group-hover:underline">{n.short(a.platform)}</span><span className={cn("block truncate text-sm", a.trouble ? "text-bad-ink" : "text-ink-2")}>{a.trouble ? (a.connections === 1 ? "Cannot be read" : `${int(a.trouble)} of ${int(a.connections)} cannot be read`) : plural(a.connections, "connection")}</span></span></span>
            <span className="flex justify-end @min-[50rem]:order-last"><Score value={a.score} /></span>
            <Cell label="Identities"><span className="num">{int(a.identities)}</span></Cell>
            <Cell label="Administrators"><span className={cn("num", !a.privileged && "text-ink-3")}>{int(a.privileged)}</span></Cell>
            <Cell label="No owner"><span className={cn("num", !a.unowned && "text-ink-3")}>{int(a.unowned)}</span></Cell>
            <Cell label="Open findings" className="@max-[50rem]:col-span-2"><Bad a={a} /></Cell>
            <Cell label="Calls, 14 days">{calls ? <Shape data={a.calls} label={`${int(calls)} calls in 14 days`} title={`${int(calls)} calls in 14 days`} className="h-7 w-full max-w-32" /> : <span className="text-ink-3">None read</span>}</Cell>
          </button></li>); })}
      </ul>
      {items.length > 6 && <div className="border-t p-2.5 text-center"><Button size="sm" look="quiet" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${items.length}`}<ChevronDown className={cn("transition-transform", all && "rotate-180")} /></Button></div>}
    </div></Panel>
  );
}
