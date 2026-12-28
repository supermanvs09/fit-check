import { Check } from "lucide-react";
import { cn } from "@/lib/cn";

export type Stop = { name: string; /** Who, when or how much, under the name. */ note?: React.ReactNode };
/** Where something is on its way: the stops in order. Green is done, the one with the outline is next. */
export function Way({ stops, now, className }: { stops: Stop[]; now: number; className?: string }) {
  return (
    <ol aria-label="Progress" className={cn("mb-5 overflow-hidden rounded-lg border bg-surface sm:flex", className)}>
      {stops.map(({ name, note }, i) => { const done = i < now, on = i === now; return (
        <li key={name} aria-current={on ? "step" : undefined} className={cn("relative flex min-w-0 flex-1 items-start gap-3 px-5 py-4 max-sm:py-3 sm:border-l sm:first:border-l-0", on && "bg-brand-soft/60")}>
          <span aria-hidden className={cn("absolute inset-x-0 top-0 h-[3px] max-sm:inset-y-0 max-sm:right-auto max-sm:h-auto max-sm:w-[3px]", done ? "bg-good" : on ? "bg-brand" : "bg-transparent")} />
          <span aria-hidden className={cn("num grid size-6 shrink-0 place-items-center rounded-full border text-sm", done ? "border-transparent bg-good text-white dark:text-black" : on ? "border-brand bg-surface text-brand-ink" : "text-ink-3")}>{done ? <Check className="size-3.5" strokeWidth={2.5} /> : i + 1}</span>
          <span className="min-w-0"><span className={cn("block", done || on ? "font-medium" : "text-ink-2")}>{name}<span className="sr-only">{done ? ", done" : on ? ", next" : ""}</span></span>{note && <span className="block truncate text-sm text-ink-3">{note}</span>}</span>
        </li>); })}
    </ol>
  );
}
