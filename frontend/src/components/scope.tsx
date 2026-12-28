"use client";
import { CaretUpDownIcon, CheckIcon, FunnelSimpleIcon } from "@phosphor-icons/react";
import { Popover } from "radix-ui";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { int } from "@/lib/format";
import { useConnections, useNames, useScope } from "@/lib/hooks";
import type { Place } from "@/lib/types";
import { PlatformMark, PlatformStack } from "./brand";
import { Button, Input, Segmented } from "./ui";

/** What the whole dashboard shows: every platform, some platforms, or some single accounts. */
export function ScopePicker({ className }: { className?: string }) {
  const [open, setOpen] = useState(false), s = useScope(), all = useConnections().data, n = useNames();
  if (!s.ready || !all?.length) return null;
  const chosen = all.filter((c) => s.connections.includes(c.id)), names = s.platforms.length ? s.platforms : [...new Set(chosen.map((c) => c.platform))];
  const text = s.all ? "All platforms" : s.platforms.length === 1 ? n.short(s.platforms[0]) : s.platforms.length ? `${s.platforms.length} platforms` : chosen.length === 1 ? chosen[0].display_name : `${s.connections.length} connections`;
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger aria-label={`What this dashboard shows: ${text}`} className={cn("flex h-10 items-center gap-2.5 rounded-md border bg-surface px-3 font-medium shadow-btn transition-colors hover:border-line-strong max-md:size-10 max-md:justify-center max-md:border-0 max-md:bg-transparent max-md:p-0 max-md:shadow-none", !s.all && "border-brand/60 bg-brand-soft text-brand-ink", className)}>
        {names.length ? <PlatformStack names={names} max={3} /> : <FunnelSimpleIcon className="size-[18px] text-ink-2 max-md:size-5" />}
        <span className="max-w-36 truncate max-md:sr-only">{text}</span><CaretUpDownIcon aria-hidden className="size-3.5 opacity-60 max-md:hidden" />
      </Popover.Trigger>
      <Popover.Portal><Popover.Content align="end" sideOffset={6} collisionPadding={8} aria-label="What this dashboard shows" className="pop-in z-[60] flex max-h-[min(36rem,80dvh)] w-[23rem] max-w-[calc(100vw-1rem)] flex-col rounded-xl border bg-surface shadow-pop"><Pick all={all} s={s} onDone={() => setOpen(false)} /></Popover.Content></Popover.Portal>
    </Popover.Root>
  );
}
const names = (all: string[]) => (all.length > 3 ? `${all.slice(0, 2).join(", ")} and ${all.length - 2} more` : all.join(", "));
/** Mounted anew each time it opens, so it starts from what is saved. */
function Pick({ all, s, onDone }: { all: Place[]; s: ReturnType<typeof useScope>; onDone: () => void }) {
  const n = useNames(), [by, setBy] = useState(s.connections.length ? "connections" : "platforms"), [picked, setPicked] = useState<string[]>(s.connections.length ? s.connections : s.platforms);
  const platforms = [...new Set(all.map((c) => c.platform))].map((k) => ({ id: k, platform: k, name: n.platform(k), sub: names(all.filter((c) => c.platform === k).map((c) => c.display_name)), count: all.filter((c) => c.platform === k).reduce((a, c) => a + c.identities, 0) })).sort((a, b) => b.count - a.count);
  const [text, setText] = useState(""), word = text.trim().toLowerCase(), found = (by === "platforms" ? platforms : all.map((c) => ({ id: c.id, platform: c.platform, name: c.display_name, sub: `${n.short(c.platform)}, ${c.scope_id}`, count: c.identities }))).filter((r) => !word || `${r.name} ${r.sub}`.toLowerCase().includes(word)), rows = found.slice(0, 200), flip = (id: string) => setPicked(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);
  return (
    <>
      <div className="px-4 pb-3 pt-4"><h2 className="text-md">What this dashboard shows</h2><p className="mb-3 text-sm text-ink-2">Every page and every number follows it. Only for you.</p>
        <Segmented label="Choose by" value={by} onChange={(v) => { setBy(v); setPicked([]); setText(""); }} items={[{ key: "platforms", label: "Platforms" }, { key: "connections", label: "Single connections" }]} />
        {(by === "platforms" ? platforms : all).length > 10 && <Input type="search" aria-label="Find one" placeholder="Name or account" value={text} onChange={(e) => setText(e.target.value)} className="mt-2.5" />}</div>
      <ul className="min-h-0 flex-1 overflow-y-auto border-t p-1.5">
        {rows.map((r) => { const on = picked.includes(r.id); return (
          <li key={r.id}><button type="button" role="checkbox" aria-checked={on} onClick={() => flip(r.id)} className={cn("item flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-left transition-colors hover:bg-sunken", on && "bg-sunken")}>
            <span className="grid size-8 shrink-0 place-items-center rounded-md border bg-white text-[#111318]"><PlatformMark name={r.platform} className="size-[18px]" /></span>
            <span className="min-w-0 flex-1"><span className="block truncate font-medium">{r.name}</span><span className="block truncate text-sm text-ink-2">{r.sub}</span></span><span className="num text-sm text-ink-2" title="Non-human identities">{int(r.count)}</span>
            <span className={cn("grid size-[18px] shrink-0 place-items-center rounded-[4px] border", on ? "border-brand bg-brand text-on-brand" : "border-line-strong")}>{on && <CheckIcon weight="bold" className="size-3" />}</span>
          </button></li>); })}
        {found.length === 0 && <li className="px-2.5 py-6 text-center text-ink-2">Nothing matches</li>}{found.length > rows.length && <li className="px-2.5 py-2 text-sm text-ink-2">{found.length - rows.length} more. Type a part of the name.</li>}
      </ul>
      <div className="flex items-center justify-between gap-2 border-t p-3"><Button look="quiet" disabled={s.all} onClick={() => { s.set({}); onDone(); }}>Show everything</Button><Button look="primary" disabled={!picked.length} onClick={() => { s.set({ [by]: picked }); onDone(); }}>Show these</Button></div>
    </>
  );
}
