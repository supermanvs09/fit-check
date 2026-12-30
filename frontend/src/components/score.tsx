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
          <Bar score={p.score} />
        </Box></li>
      ))}
    </ul>
  );
}
/** Where the score is lost: every area with its score, and its open findings by how bad they are. The more there are, the stronger the colour. */
export function Areas({ items, open }: { items: Pick<Pillar, "pillar" | "name" | "score">[]; open: ({ pillar: string } & Counts)[] }) {
  const at = Object.fromEntries(open.map((o) => [o.pillar, o])), most = Math.max(1, ...open.flatMap((o) => SEVS.map((s) => o[s])));
  return (
    <div role="table" aria-label="Areas with their score and open findings" className="grid grid-cols-4 gap-1.5 md:grid-cols-[minmax(10rem,1fr)_repeat(4,minmax(3.75rem,5.5rem))]">
      <div role="row" className="contents text-sm text-ink-3"><span role="columnheader" className="pb-1 max-md:sr-only">Area and score</span>{SEVS.map((s) => <span key={s} role="columnheader" className="pb-1 text-center">{human(s)}</span>)}</div>
      {items.map((p) => (
        <div role="row" key={p.pillar} className="contents">
          <div role="rowheader" className="min-w-0 self-center max-md:col-span-4 max-md:mt-2 md:pr-5"><Link href={`/findings?pillar=${p.pillar}`} className="group block"><span className="flex items-baseline justify-between gap-3"><span className="truncate group-hover:underline">{p.name}</span><span className="num font-semibold">{p.score === null ? "–" : Math.round(p.score)}</span></span><Bar score={p.score} /></Link></div>
          {SEVS.map((s) => { const n = at[p.pillar]?.[s] ?? 0; return (
            <div role="cell" key={s}>{n ? <Link href={`/findings?pillar=${p.pillar}&severity=${s}`} aria-label={`${p.name}: ${int(n)} ${human(s).toLowerCase()}`} className="heat num grid h-11 place-items-center rounded-md font-semibold" style={{ background: `color-mix(in oklab, var(--sev-${s}) ${Math.round(14 + Math.sqrt(n / most) * 34)}%, var(--surface))` }}>{n > 9999 ? short(n) : int(n)}</Link> : <span className="grid h-11 place-items-center rounded-md bg-soft text-ink-3">0</span>}</div>); })}
        </div>
      ))}
    </div>
  );
}
const Bar = ({ score }: { score: number | null }) => <span aria-hidden className="mt-1.5 block h-2 overflow-hidden rounded-full bg-[var(--track)]"><span className="block h-full rounded-full" style={{ width: `${score ?? 0}%`, background: score === null ? undefined : `var(--band-${score >= 80 ? "healthy" : score >= 60 ? "fair" : score >= 40 ? "poor" : "critical"})` }} /></span>;
const Box = ({ plain, href, children }: { plain?: boolean; href: string; children: React.ReactNode }) => (plain ? <div>{children}</div> : <Link href={href} className="group block">{children}</Link>);
