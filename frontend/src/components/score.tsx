"use client";
import Link from "next/link";
import { cn } from "@/lib/cn";
import { human, int, plural, short } from "@/lib/format";
import type { Counts, Pillar, Win } from "@/lib/types";
import { PlatformTile } from "./brand";
import { SEVS } from "./labels";

/** Open findings by how bad they are. Each number opens its list. */
export const Open = ({ counts, className }: { counts: Counts; className?: string }) => (
  <ul className={cn("grid grid-cols-4 gap-px overflow-hidden rounded-md border bg-line text-center", className)}>
    {SEVS.map((s) => <li key={s} className="bg-surface"><Link href={`/findings?severity=${s}`} className="block px-1 py-2.5 transition-colors hover:bg-soft"><span className="figure block text-lg" title={int(counts[s])}>{counts[s] > 9999 ? short(counts[s]) : int(counts[s])}</span><span className="mt-0.5 flex items-center justify-center gap-1.5 text-sm text-ink-2"><span aria-hidden className="size-1.5 rounded-full" style={{ background: `var(--sev-${s})` }} />{human(s)}</span></Link></li>)}
  </ul>
);
/** What raises the score most for the least work. */
export function Wins({ items }: { items: Win[] }) {
  if (!items.length) return <p className="text-ink-2">Nothing left that would raise the score.</p>;
  return <ul className="-mx-2">{items.map((w) => <li key={w.rule_id}><Link href={`/guardrails/${w.rule_id}`} className="item flex items-center gap-3 rounded-md px-2 py-2 transition-colors hover:bg-sunken"><PlatformTile name={w.platform} /><span className="min-w-0 flex-1"><span className="block truncate font-medium">{w.fix}</span><span className="block truncate text-sm text-ink-2">{w.name}, {plural(w.subjects, "identity", "identities")}</span></span><span className="num shrink-0 rounded-sm bg-good-soft px-1.5 py-0.5 text-sm font-medium text-good-ink" title="Points the score would gain">+{w.gain.toFixed(1)}</span></Link></li>)}</ul>;
}

export function Pillars({ items, className, plain }: { items: Pick<Pillar, "pillar" | "name" | "score">[]; className?: string; plain?: boolean }) {
  return (
    <ul className={cn("parts space-y-3.5", className)}>
      {items.map((p) => (
        <li key={p.pillar} className="dim"><Box href={`/findings?pillar=${p.pillar}`} plain={plain}>
          <span className="flex items-baseline justify-between gap-3"><span className="truncate group-hover:underline">{p.name}</span><span className="num font-medium">{p.score === null ? "–" : Math.round(p.score)}</span></span>
          <span aria-hidden className="mt-1.5 block h-2 overflow-hidden rounded-full bg-[var(--track)]"><span className="block h-full rounded-full" style={{ width: `${p.score ?? 0}%`, background: p.score === null ? undefined : p.score >= 80 ? "var(--band-healthy)" : p.score >= 60 ? "var(--band-fair)" : p.score >= 40 ? "var(--band-poor)" : "var(--band-critical)" }} /></span>
        </Box></li>
      ))}
    </ul>
  );
}
const Box = ({ plain, href, children }: { plain?: boolean; href: string; children: React.ReactNode }) => (plain ? <div>{children}</div> : <Link href={href} className="group block">{children}</Link>);
