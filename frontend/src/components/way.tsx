import { Check } from "lucide-react";
import { cn } from "@/lib/cn";

/** Where something is on its way: the stops in order, the one that is next has an outline. */
export function Way({ stops, now }: { stops: string[]; now: number }) {
  return <ol aria-label="Progress" className="mb-5 grid gap-px overflow-hidden rounded-lg border bg-line" style={{ gridTemplateColumns: `repeat(${stops.length}, minmax(0, 1fr))` }}>{stops.map((name, i) => { const done = i < now, on = i === now; return <li key={name} aria-current={on ? "step" : undefined} className={cn("flex items-center gap-2.5 bg-surface px-4 py-3 max-sm:flex-col max-sm:px-2 max-sm:text-center max-sm:text-sm", !done && !on && "text-ink-3")}><span aria-hidden className={cn("num grid size-6 shrink-0 place-items-center rounded-full border text-sm", done ? "border-transparent bg-good-soft text-good-ink" : on && "border-brand text-brand-ink")}>{done ? <Check className="size-3.5" /> : i + 1}</span>{name}<span className="sr-only">{done ? ", done" : on ? ", next" : ""}</span></li>; })}</ol>;
}
