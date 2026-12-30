"use client";
import { Check, ChevronsUpDown, Scissors } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { plural, time } from "@/lib/format";
import type { Possible } from "@/lib/types";
import { FAR, hot, Line, Mark, Way, whatNext, where, type Seen } from "./story";
import { Tip } from "./ui";

/**
 * The attack as cards on a map. A column is how far the attacker was by then, from top to bottom is time, so the line can
 * be followed without a legend: down inside a column, then over into the next. What may follow stands apart, with broken lines.
 */
const NEXT = 104, GAP = 26, TOP = 74, MANY = 5;
const Sign = ({ look, children }: { look: string; children: React.ReactNode }) => <span className="inline-flex items-center gap-2"><span aria-hidden className={cn("size-3 rounded-[4px]", look)} />{children}</span>;
const Arrow = ({ dashed, children }: { dashed?: boolean; children: React.ReactNode }) => <span className="inline-flex items-center gap-2"><svg aria-hidden viewBox="0 0 28 10" className="h-2.5 w-7"><path d="M1 5H25" stroke={dashed ? "var(--ink-3)" : "var(--ink-2)"} strokeWidth={1.75} strokeDasharray={dashed ? "4 3" : undefined} /><path d="M21.5 1.5L25.5 5L21.5 8.5" fill="none" stroke={dashed ? "var(--ink-3)" : "var(--ink-2)"} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" /></svg>{children}</span>;
type Spot = { k: string; x: number; y: number; h: number; col: number; s?: Seen; i: number; p?: Possible; rest?: number; bad?: number };

export function Flow({ steps, next, open, room, picked, now, lit, onPick }: { steps: Seen[]; next: Possible[]; open: boolean; room: number; picked: string; /** The step that is played, -1 when nothing is. */ now: number; lit: Set<string> | null; onPick: (k: string) => void }) {
  const [full, setFull] = useState<number[]>([]);
  // Once an administrator, the attacker stays one: a later small step does not bring them back.
  const cols: { reach: number; steps: number[] }[] = []; let top = 0;
  steps.forEach((s, i) => { const r = Math.max(top, s.reach || 1); if (r > top) { cols.push({ reach: r, steps: [] }); top = r; } cols.at(-1)!.steps.push(i); });
  const n = cols.length + (next.length ? 1 : 0), pad = n > 4 ? 18 : 24, least = n > 4 ? 40 : 52, W = Math.floor(Math.max(164, Math.min(268, (room - pad * 2 - least * (n - 1)) / n))), gap = n > 1 ? Math.max(least, Math.min(120, (room - pad * 2 - n * W) / (n - 1))) : 0, used = n * W + (n - 1) * gap, wide = Math.max(room, used + pad * 2), x = (c: number) => (wide - used) / 2 + c * (W + gap);
  // As high as the longest name needs, the same for all.
  const H = steps.some((s) => s.name.length * 7.9 > W - 26) ? 128 : 108, spots: Spot[] = [];
  cols.forEach((c, col) => {
    const cut = c.steps.length > MANY && !full.includes(col); let y = TOP;
    c.steps.forEach((i, at) => {
      if (cut && at >= 2 && at < c.steps.length - 2) { if (at === 2) { spots.push({ k: `more${col}`, x: x(col), y, h: 44, col, i, rest: c.steps.length - 4, bad: c.steps.slice(2, -2).filter((v) => hot(steps[v])).length }); y += 44 + GAP; } return; }
      spots.push({ k: `s${i}`, x: x(col), y, h: H, col, i, s: steps[i] }); y += H + GAP;
    });
  });
  const chain = [...spots], last = chain.at(-1)!, ways: Spot[] = next.map((p, i) => ({ k: `n${i}`, x: x(n - 1), y: TOP + i * (NEXT + 14), h: NEXT, col: n - 1, i, p })), tall = Math.max(...[...chain, ...ways].map((s) => s.y + s.h)) + 30;
  const playing = now >= 0, came = (s: Spot) => !playing || s.i <= now;
  /** From the side of one card into the side of another, with round corners. */
  const side = (a: Spot, b: Spot) => { const x1 = a.x + W, y1 = a.y + a.h / 2, x2 = b.x, y2 = b.y + b.h / 2, m = (x1 + x2) / 2, r = Math.min(10, Math.abs(y2 - y1) / 2), v = Math.sign(y2 - y1); return Math.abs(y2 - y1) < 2 ? `M${x1} ${y1}H${x2 - 7}` : `M${x1} ${y1}H${m - r}Q${m} ${y1} ${m} ${y1 + v * r}V${y2 - v * r}Q${m} ${y2} ${m + r} ${y2}H${x2 - 7}`; };
  /** Only the last bit into the card: the way down to it is drawn once, for the outermost ones. */
  const branch = (a: Spot, b: Spot) => { const m = a.x + W + (b.x - a.x - W) / 2, y1 = a.y + a.h / 2, y2 = b.y + b.h / 2, v = Math.sign(y2 - y1), r = Math.min(10, Math.abs(y2 - y1) / 2); return `M${m} ${y2 - v * r}Q${m} ${y2} ${m + r} ${y2}H${b.x - 7}`; };
  const tip = (tone: string, x: number, y: number, down: boolean) => <path d={down ? `M${x - 4.5} ${y - 7}L${x} ${y - 1.5}L${x + 4.5} ${y - 7}` : `M${x - 7} ${y - 4.5}L${x - 1.5} ${y}L${x - 7} ${y + 4.5}`} fill="none" stroke={tone} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" />;
  return (
    <div className="overflow-x-auto bg-canvas"><div className="fade-in relative" style={{ width: wide, height: tall }}>
      {cols.map((c, i) => { const first = steps[c.steps[0]].events[0]?.first_at; return (
        <div key={c.reach} className="absolute top-4 flex items-start gap-2.5" style={{ left: x(i), width: W }}><span aria-hidden className="mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-full bg-bad text-white dark:text-black"><Check className="size-3" strokeWidth={3} /></span><div className="min-w-0"><h3 className="truncate leading-snug">{FAR[c.reach - 1][1]}</h3><p className="num truncate text-sm leading-snug text-ink-2">{first ? time(first) : plural(c.steps.length, "step")}</p></div></div>); })}
      {next.length > 0 && <div className="absolute top-4 flex items-start gap-2.5" style={{ left: x(n - 1), width: W }}><span aria-hidden className="mt-0.5 size-[18px] shrink-0 rounded-full border-2 border-dashed border-ink-3" /><div className="min-w-0"><Tip text={`${whatNext(next, open)}. It is what usually follows after these steps in known attacks.`}><h3 className="truncate leading-snug">{open ? "May come next" : "Could have come"}</h3></Tip><p className="truncate text-sm leading-snug text-ink-2">Not seen here</p></div></div>}
      <svg aria-hidden width={wide} height={tall} className="pointer-events-none absolute inset-0">
        {chain.slice(1).map((b, i) => { const a = chain[i], on = came(b), down = a.col === b.col, tone = playing && on && b.i === now ? "var(--bad)" : "var(--ink-2)"; return <g key={b.k} opacity={on ? 1 : 0.18} className="transition-opacity duration-300"><path key={String(playing && b.i === now)} pathLength={1} d={down ? `M${a.x + W / 2} ${a.y + a.h}V${b.y - 2}` : side(a, b)} fill="none" stroke={tone} strokeWidth={1.75} className={playing && b.i === now ? "drawn" : undefined} />{down ? tip(tone, b.x + W / 2, b.y, true) : tip(tone, b.x, b.y + b.h / 2, false)}</g>; })}
        {ways.map((b, i) => { const off = playing || (lit !== null && !lit.has(b.p!.name)); return <g key={b.k} opacity={off ? 0.25 : 1} className="transition-opacity duration-200"><path d={i === 0 || i === ways.length - 1 ? side(last, b) : branch(last, b)} fill="none" stroke="var(--ink-3)" strokeWidth={1.5} strokeDasharray="4 4" />{tip("var(--ink-3)", b.x, b.y + b.h / 2, false)}</g>; })}
      </svg>
      <ol aria-label="What happened">{chain.map((c) => { if (!c.s) return <li key={c.k}><button type="button" onClick={() => setFull([...full, c.col])} style={{ left: c.x, top: c.y, width: W, height: c.h }} className="item pile absolute flex items-center justify-center gap-2 rounded-lg border bg-surface text-sm font-medium text-ink-2 hover:border-ink-3 hover:text-ink"><ChevronsUpDown aria-hidden className="size-4" />{plural(c.rest!, "more step")}{c.bad! > 0 && <span className="text-bad-ink">{c.bad} critical</span>}</button></li>;
        const s = c.s, red = hot(s), at = s.events[0]?.first_at, on = picked === c.k || now === c.i; return (
          <li key={c.k}><button type="button" aria-pressed={picked === c.k} onClick={() => onPick(c.k)} style={{ left: c.x, top: c.y, width: W, height: H }} className={cn("item absolute flex flex-col rounded-lg border bg-surface p-3 text-left shadow-btn transition-[opacity,border-color,box-shadow] duration-200 hover:border-ink-3 hover:shadow-card", on && "border-brand ring-3 ring-brand/20 hover:border-brand", !came(c) && "opacity-35")}>
            <span className="flex w-full items-center gap-2.5"><span aria-hidden className={cn("grid size-8 shrink-0 place-items-center rounded-md", red ? "bg-bad text-white dark:text-black" : "bg-ink text-surface")}><Mark m={s} className="size-[18px]" /></span><span className="num min-w-0 flex-1 text-sm leading-4"><span className="sr-only">Step {c.i + 1}: </span><span className="block truncate text-ink-2">{s.mitre_id || `Step ${c.i + 1}`}</span>{at && <span className="block text-ink-3">{time(at)}</span>}</span></span>
            <span className="mt-2 line-clamp-2 font-medium leading-snug">{s.name}</span><span className="mt-auto block w-full truncate text-sm leading-snug text-ink-2"><Line w={where(s)} /></span>
            {c.i === steps.length - 1 && open && <span className="absolute -bottom-2.5 left-1/2 -translate-x-1/2 rounded-full bg-brand px-2.5 text-sm font-medium leading-5 text-on-brand">Current</span>}
          </button></li>); })}</ol>
      {ways.length > 0 && <ol aria-label={whatNext(next, open)}>{ways.map((b) => { const p = b.p!, cut = p.state === "cut"; return (
        <li key={b.k}><button type="button" aria-pressed={picked.split(".")[0] === b.k} onClick={() => onPick(b.k)} style={{ left: b.x, top: b.y, width: W, height: NEXT }} className={cn("item absolute flex items-start gap-2.5 rounded-lg border border-dashed border-ink-3/70 bg-surface p-3 text-left transition-[opacity,border-color] duration-200 hover:border-ink-2", picked.split(".")[0] === b.k && "border-solid border-brand ring-3 ring-brand/20", (playing || (lit !== null && !lit.has(p.name))) && "opacity-35")}>
          <span aria-hidden className={cn("grid size-8 shrink-0 place-items-center rounded-md", cut ? "bg-good-soft text-good-ink" : "bg-sunken text-ink-2")}>{cut ? <Scissors className="size-4" /> : <Mark m={p} className="size-[18px]" />}</span>
          <span className="flex h-full min-w-0 flex-1 flex-col">{p.mitre_id && <span className="num text-sm leading-snug text-ink-2">{p.mitre_id}</span>}<span className="line-clamp-2 font-medium leading-snug">{p.name}</span><span className="mt-auto block text-sm leading-snug text-ink-2"><Way p={p} open={open} /></span></span>
        </button></li>); })}</ol>}
    </div>
      <p className="sticky left-0 flex w-max flex-wrap gap-x-5 px-5 pb-4 text-sm text-ink-2" style={{ maxWidth: room }}><Arrow>Confirmed</Arrow>{next.length > 0 && <Arrow dashed>{open ? "Possible next, not seen here" : "Could have come, not seen"}</Arrow>}{steps.some(hot) && <Sign look="bg-bad">Critical</Sign>}{!steps.every(hot) && <Sign look="bg-ink">Other steps</Sign>}<span>Click a card for details</span></p>
    </div>
  );
}
