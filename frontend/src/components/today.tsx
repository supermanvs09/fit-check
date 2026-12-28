"use client";
import { CalendarBlankIcon, CaretUpDownIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { Popover } from "radix-ui";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { date, daysTo } from "@/lib/format";
import { useHome } from "@/lib/hooks";
import { PlatformTile } from "./brand";
import { Severity } from "./labels";

/** The date at the top of every page. Pressed, it says what expires and which fixes are due. */
export function Today({ className }: { className?: string }) {
  const [open, setOpen] = useState(false), h = useHome().data, close = () => setOpen(false), plans = (h?.todo ?? []).filter((t) => t.kind === "plan_apply").slice(0, 3);
  const head = "px-3 pb-1 pt-2.5 text-xs font-medium uppercase tracking-[0.06em] text-ink-3", row = "item flex items-center gap-3 rounded-md px-3 py-2 hover:bg-sunken";
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className={cn("item -ml-2 flex h-10 items-center gap-2.5 rounded-md px-2 text-md font-medium transition-colors hover:bg-active", className)}>
        <CalendarBlankIcon aria-hidden className="size-5 text-ink-2" />{new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long" }).format(new Date())}<CaretUpDownIcon aria-hidden className="size-3.5 text-ink-3" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="start" sideOffset={6} collisionPadding={8} aria-label="Coming up" className="pop-in z-[60] w-[21rem] rounded-xl border bg-surface p-1.5 shadow-pop">
          <h2 className={head}>Credentials that expire next</h2>
          {h?.expiring.length ? <ul>{h.expiring.slice(0, 4).map((c) => <li key={c.id}><Link href={`/records/${c.id}`} onClick={close} className={row}><PlatformTile name={c.platform} type={c.type} className="size-8" /><span className="min-w-0"><span className="block truncate font-medium">{c.name}</span><span className="block truncate text-sm text-ink-2">{date(c.expires_at)}, {daysTo(c.expires_at)}</span></span></Link></li>)}</ul> : <p className="px-3 pb-2 text-ink-2">{h ? "None in the next 30 days." : "Loading…"}</p>}
          <h2 className={cn(head, "mt-1.5 border-t")}>Approved fixes to carry out</h2>
          {plans.length ? <ul>{plans.map((t) => <li key={t.id}><Link href={`/plans/${t.id}`} onClick={close} className={row}><Severity value={t.severity} bare /><span className="min-w-0"><span className="block truncate font-medium">{t.title}</span><span className="block text-sm text-ink-2">{t.detail}</span></span></Link></li>)}</ul> : <p className="px-3 pb-2 text-ink-2">{h ? "Nothing is due." : "Loading…"}</p>}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
