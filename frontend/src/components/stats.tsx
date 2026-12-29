"use client";
import type { Icon } from "@phosphor-icons/react";
import Link from "next/link";
import { cn } from "@/lib/cn";
import { short } from "@/lib/format";
import { Roll } from "./motion";
import { Tip } from "./ui";

/** Small bars without an axis: only the shape of a period. The number beside them says how much. */
export function Spark({ data, color = "var(--series-1)", className }: { data: number[]; color?: string; className?: string }) {
  const size = Math.ceil(data.length / 15), days = Array.from({ length: Math.ceil(data.length / size) }, (_, i) => data.slice(i * size, i * size + size).reduce((a, b) => a + b, 0)), top = Math.max(1, ...days);
  return (
    <span aria-hidden className={cn("spark flex h-11 items-end gap-[3px]", className)}>
      {days.map((n, i) => <span key={i} className={cn("w-[5px] rounded-[2px] transition-opacity", !n && "bg-[var(--track)]")} style={{ height: `${n ? Math.max(16, (n / top) * 100) : 10}%`, background: n ? color : undefined }} />)}
    </span>
  );
}
/** How much a number moved. Green when that is good, whichever way it went. */
export function Change({ by, good = "up", unit = "", about, digits = 0 }: { by: number | null | undefined; good?: "up" | "down" | "none"; unit?: string; about: string; digits?: number }) {
  if (by === null || by === undefined || Math.abs(by) < (digits ? 0.05 : 0.5)) return null;
  const up = by > 0, fine = up === (good === "up"), size = Math.abs(by), text = size >= 1000 ? short(size) : size.toFixed(digits);
  return <Tip text={about}><span tabIndex={0} aria-label={`${up ? "Up" : "Down"} ${Math.abs(by).toFixed(digits)}${unit}, ${about}`} className={cn("num inline-flex items-center gap-0.5 whitespace-nowrap rounded-sm px-1.5 py-0.5 text-xs font-medium", good === "none" ? "bg-sunken text-ink-2" : fine ? "bg-good-soft text-good-ink" : "bg-bad-soft text-bad-ink")}>{up ? "↑" : "↓"} {text}{unit}</span></Tip>;
}
export type Stat = { key: string; label: React.ReactNode; value: React.ReactNode; note?: React.ReactNode; change?: React.ReactNode; icon?: Icon; href?: string; spark?: React.ReactNode };
const show = (v: React.ReactNode) => (typeof v === "number" ? <Roll n={v} /> : v);
/** An odd one at the end takes the whole line where there are two in a line. */
const ODD = "max-lg:[&>li:last-child:nth-child(odd)]:col-span-2";
const STRIP = "grid gap-px overflow-hidden rounded-lg border bg-line [&>li]:relative [&>li]:min-w-0 [&>li]:bg-surface";
const Name = ({ s }: { s: Stat }) => <span className="flex items-center gap-2 text-ink-2">{s.icon && <s.icon aria-hidden className="size-[18px] shrink-0 text-ink-3" />}{s.href ? <Link href={s.href} className="min-w-0 truncate after:absolute after:inset-0">{s.label}</Link> : <span className="min-w-0 truncate">{s.label}</span>}</span>;
/** The few numbers that matter on a page, in one frame with thin lines between them. */
export function Stats({ items, className, label, two }: { items: Stat[]; className?: string; label: string; two?: boolean }) {
  return (
    <ul aria-label={label} className={cn(STRIP, "grid-cols-2", two ? "" : items.length === 3 ? "max-md:[&>li:last-child]:col-span-2 md:grid-cols-3" : cn(ODD, "lg:grid-cols-4"), className)}>
      {items.map((s) => (
        <li key={s.key} className="cell @container p-4 transition-colors md:p-5">
          <Name s={s} />
          <div className="mt-3 flex items-end justify-between gap-3">
            <div className="min-w-0"><div className="flex flex-wrap items-center gap-x-2.5 gap-y-1"><span className="figure text-3xl max-md:text-2xl">{show(s.value)}</span>{s.change}</div>{s.note && <div className="mt-0.5 text-sm text-ink-2">{s.note}</div>}</div>
            {s.spark && <div className="hidden @min-[12.5rem]:block">{s.spark}</div>}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** The same in one low row, for the top of a list. Left out on phones, where the list itself comes first. */
export function StatRow({ items, label, className }: { items: Stat[]; label: string; className?: string }) {
  return (
    <ul aria-label={label} className={cn(STRIP, "mb-6 max-md:hidden", items.length === 3 ? "grid-cols-3" : items.length === 2 ? "grid-cols-2" : "grid-cols-2 lg:grid-cols-4", className)}>
      {items.map((s) => (
        <li key={s.key} className="cell px-5 py-4 transition-colors">
          <Name s={s} />
          {/* The line beside the number is left out where it has no room: it wraps, and what wraps is out of sight. */}
          <div className="mt-1.5 flex h-[3.25rem] flex-wrap items-end justify-between gap-3 overflow-hidden">
            <div className="max-w-full"><div className="flex items-center gap-2"><span className="figure text-2xl">{show(s.value)}</span><span className="relative">{s.change}</span></div><div className="truncate text-sm text-ink-3">{s.note || "\u00a0"}</div></div>
            {s.spark && <div className="mb-1">{s.spark}</div>}
          </div>
        </li>
      ))}
    </ul>
  );
}

export type Choice = { key: string; label: string; value: React.ReactNode; note?: string; icon: Icon; href: string; /** Something here waits for a person. */ hot?: boolean };
/** Numbers that are also the way to what they count: the chosen one stands out and its content is below, on the same page. */
export function Choices({ items, on, label, className }: { items: Choice[]; on: string; label: string; className?: string }) {
  return (
    <nav aria-label={label} className={cn("mb-5", className)}>
      <ul className={cn("grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-line max-lg:[&>li:first-child:nth-last-child(odd)]:col-span-2", items.length === 5 ? "lg:grid-cols-5" : "lg:grid-cols-4")}>
        {items.map((s) => { const is = s.key === on; return (
          <li key={s.key} className="min-w-0 bg-surface">
            <Link href={s.href} scroll={false} aria-current={is ? "true" : undefined} className={cn("cell relative block h-full px-4 py-3 transition-colors md:px-5 md:py-4", is ? "bg-brand-soft" : "hover:bg-soft")}>
              <span className={cn("flex items-center gap-2", is ? "font-medium text-brand-ink" : "text-ink-2")}><s.icon aria-hidden weight={is ? "fill" : "regular"} className={cn("size-[18px] shrink-0", !is && (s.hot ? "text-bad" : "text-ink-3"))} /><span className="min-w-0 truncate">{s.label}</span></span>
              <span className="figure mt-1.5 block text-2xl">{show(s.value)}</span>
              <span className={cn("block truncate text-sm max-md:hidden", is ? "text-ink-2" : "text-ink-3")}>{s.note || "\u00a0"}</span>
              {is && <span aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 bg-brand" />}
            </Link>
          </li>); })}
      </ul>
    </nav>
  );
}
