"use client";
import type { Icon } from "@phosphor-icons/react";
import { ArrowRight, ChevronDown, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { int } from "@/lib/format";
import { useWidth } from "@/lib/hooks";
import { PlatformTile } from "./brand";

/**
 * Who leads to what, from left to right. Every column has a name, lines run only in the space between two columns and end
 * at the edge of a card, and what comes in large numbers is one card that opens. So it stays readable with ten things or a thousand.
 */
export type Spot = { id: string; name: string; line?: React.ReactNode; /** A service with its own sign, or a plain one. */ face?: { platform: string; type?: string }; sign?: Icon; end?: React.ReactNode; /** What it is, in one word: things of one kind fold together. */ kind: string; /** The higher, the later it is folded away. */ weight?: number; hot?: boolean };
export type Lane = { key: string; title: string; spots: Spot[] };
export type Tie = { from: string; to: string; hot?: boolean; heavy?: boolean; /** Two things of one column: the line is there without choosing one of them. */ stay?: boolean; /** What it says on the other card when one end is chosen. */ words?: [onTarget: string, onSource: string] };
type Row = { id: string; lane: number; h: number; spots: Spot[]; pile?: string; way?: boolean };

const H = 56, GAP = 14, TOP = 54, LINE = 38, SHOWN = 7, LINES = 20;
/** "12 S3 buckets", "3 policies" */
export const many = (n: number, word: string) => `${int(n)} ${n === 1 ? word : /[^aeiou]y$/.test(word) ? `${word.slice(0, -1)}ies` : /(s|x|ch|sh)$/.test(word) ? `${word}es` : `${word}s`}`;

/** At most so many cards in one column: the most frequent kinds are folded first, the gravest things last. */
function fold(lane: Lane, at: number, most: number): Row[] {
  const one = (s: Spot): Row => ({ id: s.id, lane: at, h: H, spots: [s] }), by = (a: Spot, b: Spot) => (b.weight ?? 0) - (a.weight ?? 0) || a.name.localeCompare(b.name), all = [...lane.spots].sort(by);
  if (all.length <= most) return all.map(one);
  const kinds = new Map<string, Spot[]>(), keep = new Set(all.filter((s) => s.hot).slice(0, Math.floor(most / 2)));
  for (const s of all) if (!keep.has(s)) kinds.set(s.kind, [...(kinds.get(s.kind) ?? []), s]);
  const piles: Row[] = []; let left = all.length;
  for (const [kind, l] of [...kinds].sort((a, b) => b[1].length - a[1].length)) {
    if (left <= most || l.length < 2) break;
    piles.push({ id: `${lane.key}/${kind}`, lane: at, h: H, spots: l, pile: many(l.length, kind) }); left -= l.length - 1;
  }
  const inside = new Set(piles.flatMap((p) => p.spots)); let single = all.filter((s) => !inside.has(s));
  if (left > most) { const n = Math.max(1, most - piles.length - 1), rest = single.slice(n); single = single.slice(0, n); if (rest.length) piles.push({ id: `${lane.key}/rest`, lane: at, h: H, spots: rest, pile: `${int(rest.length)} more` }); }
  return [...single.map(one), ...piles];
}
/** Puts everything as near as possible to where it wants to be, in the same order and never one over the other. */
function settle(want: number[], high: number[]): number[] {
  const off: number[] = []; let o = 0; high.forEach((h, i) => { o += i ? high[i - 1] / 2 + GAP + h / 2 : 0; off.push(o); });
  const blocks: { sum: number; n: number }[] = [];
  want.forEach((w, i) => { let b = { sum: w - off[i], n: 1 }; while (blocks.length && blocks.at(-1)!.sum / blocks.at(-1)!.n > b.sum / b.n) { const p = blocks.pop()!; b = { sum: p.sum + b.sum, n: p.n + b.n }; } blocks.push(b); });
  return blocks.flatMap((b) => Array<number>(b.n).fill(b.sum / b.n)).map((m, i) => m + off[i]);
}
type Step = { from: string; to: string };
/** Folds earlier when many lead to many: twenty lines can be followed, a hundred cannot. */
function arrange(lanes: Lane[], ties: Tie[], open: string, most: number) {
  for (; most > 4; most--) {
    const home = new Map(lanes.flatMap((l, i) => fold(l, i, most)).flatMap((r) => r.spots.map((s) => [s.id, r.id] as const)));
    if (new Set(ties.map((t) => `${home.get(t.from)}>${home.get(t.to)}`)).size <= LINES) break;
  }
  const cols = lanes.map((l, i) => fold(l, i, most)), home = new Map<string, Row>();
  for (const r of cols.flat()) { for (const s of r.spots) home.set(s.id, r); if (r.id === open && r.pile) r.h = H + Math.min(r.spots.length, SHOWN) * LINE + (r.spots.length > SHOWN ? 54 : 9); }
  // A line past a column gets a place of its own in it, so that it never runs behind a card.
  const steps: Step[] = [], ways = new Map<string, Row>(), done = new Set<string>();
  for (const t of ties) {
    const a = home.get(t.from), b = home.get(t.to); if (!a || !b || b.lane <= a.lane || done.has(`${a.id}>${b.id}`)) continue;
    done.add(`${a.id}>${b.id}`); let last = a.id;
    for (let l = a.lane + 1; l < b.lane; l++) { const id = `way/${b.id}/${l}`; if (!ways.has(id)) { const w: Row = { id, lane: l, h: 8, spots: [], way: true }; ways.set(id, w); cols[l].push(w); } if (!done.has(`${last}>${id}`)) steps.push({ from: last, to: id }); done.add(`${last}>${id}`); last = id; }
    if (last === a.id || !done.has(`${last}>${b.id}`)) steps.push({ from: last, to: b.id }); done.add(`${last}>${b.id}`);
  }
  const near = new Map<string, string[]>(), link = (a: string, b: string) => near.set(a, [...(near.get(a) ?? []), b]);
  for (const s of steps) { link(s.from, s.to); link(s.to, s.from); }
  const mid = new Map<string, number>(), mean = (id: string) => { const l = (near.get(id) ?? []).map((x) => mid.get(x)).filter((x) => x !== undefined); return l.length ? l.reduce((a, b) => a + b, 0) / l.length : undefined; };
  const stack = (c: Row[]) => { let y = -(c.reduce((n, r) => n + r.h + GAP, -GAP) / 2); for (const r of c) { mid.set(r.id, y + r.h / 2); y += r.h + GAP; } };
  cols.forEach(stack);
  // First the order that crosses the fewest lines, then the heights that make them straight.
  for (let i = 0; i < 6; i++) for (const c of i % 2 ? [...cols].reverse() : cols) { const w = new Map(c.map((r) => [r.id, mean(r.id) ?? mid.get(r.id)!])); c.sort((a, b) => w.get(a.id)! - w.get(b.id)!); stack(c); }
  for (let i = 0; i < 8; i++) for (const c of i % 2 ? [...cols].reverse() : cols) { const y = settle(c.map((r) => mean(r.id) ?? mid.get(r.id)!), c.map((r) => r.h)); c.forEach((r, k) => mid.set(r.id, y[k])); }
  const rows = cols.flat(), low = Math.min(...rows.map((r) => mid.get(r.id)! - r.h / 2)), tall = Math.max(...rows.map((r) => mid.get(r.id)! + r.h / 2)) - low;
  return { cols, rows, home, top: new Map(rows.map((r) => [r.id, mid.get(r.id)! - r.h / 2 - low])), tall };
}

export function Lanes({ label, lanes, ties, picked, onPick, start = 0, most = 8, through }: {
  label: string; lanes: Lane[]; ties: Tie[]; picked: string; onPick: (id: string) => void; /** The column to begin with where not all of them fit. */ start?: number; /** Cards in one column before they fold. */ most?: number; /** Choosing one shows the whole way to it and behind it, not only what is next to it. */ through?: boolean;
}) {
  const [room, frame] = useWidth(), scroll = useRef<HTMLDivElement>(null), [open, setOpen] = useState(""), [over, setOver] = useState("");
  const g = useMemo(() => arrange(lanes, ties, open, most), [lanes, ties, open, most]);
  const n = lanes.length, close = n > 4 || room < 760, pad = close ? 16 : 24, least = close && n < 5 ? 36 : 44, fit = (room - pad * 2 - least * (n - 1)) / n, W = fit < 168 ? 204 : Math.floor(Math.min(272, fit)), gap = n > 1 ? Math.max(least, Math.min(140, (room - pad * 2 - n * W) / (n - 1))) : 0, used = n * W + (n - 1) * gap, wide = Math.max(room, used + pad * 2), x = (l: number) => (wide - used) / 2 + l * (W + gap);
  const tall = TOP + g.tall + 28, y = (id: string) => TOP + g.top.get(id)!, mouth = (r: Row) => y(r.id) + (r.pile ? H / 2 : r.h / 2);
  useEffect(() => { const e = scroll.current; if (e && room) e.scrollLeft = start ? x(start) - (room > 2 * W + gap ? (room - W) / 2 : pad + 24) : 0; }, [room > 0, start, n]); // eslint-disable-line react-hooks/exhaustive-deps

  // What lights up: the thing itself, and what it is tied to.
  const lit = useMemo(() => {
    const from = picked || over; if (!from) return null;
    const seen = new Set(g.rows.find((r) => r.id === from && r.pile)?.spots.map((s) => s.id) ?? [from]), said = new Map<string, string>(), on = new Set<Tie>();
    const walk = (dir: "from" | "to") => { let front = new Set(seen); const been = new Set(seen); while (front.size) { const next = new Set<string>(); for (const t of ties) { const other = dir === "from" ? t.to : t.from; if (!front.has(t[dir])) continue; on.add(t); if (t.words && front.has(from)) said.set(other, t.words[dir === "from" ? 0 : 1]); if (!been.has(other)) { been.add(other); next.add(other); } } front = through ? next : new Set(); } return been; };
    const all = new Set([...walk("from"), ...walk("to")]);
    return { ids: all, on, said };
  }, [g, ties, picked, over, through]);
  const lights = (r: Row) => !lit || r.spots.some((s) => lit.ids.has(s.id));

  const curve = (x1: number, y1: number, x2: number, y2: number) => { const c = (x2 - x1) / 2; return `C${x1 + c} ${y1} ${x2 - c} ${y2} ${x2} ${y2}`; };
  /** One line for all that runs from one card to another. */
  const lines = new Map<string, { d: string; ends: [number, number][]; hot: boolean; heavy: boolean; lit: boolean; aside: boolean; stay: boolean }>();
  if (room) for (const t of ties) {
    const a = g.home.get(t.from), b = g.home.get(t.to); if (!a || !b || a === b) continue;
    const k = `${a.id}>${b.id}`, old = lines.get(k), on = Boolean(lit?.on.has(t)); if (old) { old.hot ||= Boolean(t.hot); old.heavy ||= Boolean(t.heavy); old.lit ||= on; continue; }
    const y1 = mouth(a), y2 = mouth(b), x1 = x(a.lane) + W; let d = "", ends: [number, number][];
    if (b.lane > a.lane) { d = `M${x1} ${y1}`; let px = x1, py = y1; for (let l = a.lane + 1; l < b.lane; l++) { const w = TOP + g.top.get(`way/${b.id}/${l}`)! + 4; d += `${curve(px, py, x(l), w)}H${x(l) + W}`; px = x(l) + W; py = w; } d += curve(px, py, x(b.lane), y2); ends = [[x1, y1], [x(b.lane), y2]]; }
    else if (b.lane === a.lane) { const r = Math.min(gap * 0.7, 26 + Math.abs(y2 - y1) / 8); d = `M${x1} ${y1}C${x1 + r} ${y1} ${x1 + r} ${y2} ${x1} ${y2}`; ends = [[x1, y1], [x1, y2]]; }
    else if (b.lane === a.lane - 1) { d = `M${x(a.lane)} ${y1}${curve(x(a.lane), y1, x(b.lane) + W, y2)}`; ends = [[x(a.lane), y1], [x(b.lane) + W, y2]]; }
    else continue;
    lines.set(k, { d, ends, hot: Boolean(t.hot), heavy: Boolean(t.heavy), lit: on, aside: b.lane <= a.lane, stay: Boolean(t.stay) });
  }
  const drawn = [...lines].filter(([, l]) => !l.aside || l.lit || l.stay).sort((a, b) => Number(a[1].lit) - Number(b[1].lit) || Number(a[1].hot) - Number(b[1].hot));
  const color = (l: { hot: boolean; lit: boolean }) => (l.hot ? "var(--bad)" : l.lit ? "var(--brand)" : "var(--wire)");

  return (
    <div ref={frame} className="relative bg-canvas">
      <div ref={scroll} role="group" aria-label={label} className="overflow-x-auto" onClick={(e) => { if (!(e.target as HTMLElement).closest("[data-card]")) onPick(""); }}>
        {room > 0 && <div className="fade-in relative" style={{ width: wide, height: tall }}>
          {lanes.map((l, i) => <p key={l.key} className="absolute top-4 flex items-baseline gap-2 text-sm font-medium text-ink-2" style={{ left: x(i) + 1, width: W }}><span className="truncate">{l.title}</span>{l.spots.length > 1 && <span className="num font-normal text-ink-3">{int(l.spots.length)}</span>}</p>)}
          {lanes.slice(1).map((l, i) => <ArrowRight key={l.key} aria-hidden className="absolute top-4 size-4 text-ink-3" style={{ left: x(i) + W + gap / 2 - 8 }} />)}
          <svg aria-hidden width={wide} height={tall} className="pointer-events-none absolute inset-0">
            {drawn.map(([k, l]) => <path key={k} d={l.d} fill="none" stroke={color(l)} strokeWidth={(l.heavy ? 2.5 : 1.5) + (l.lit ? 0.5 : 0)} opacity={lit && !l.lit ? 0.25 : 1} className="transition-[opacity,stroke] duration-150" />)}
          </svg>
          {g.cols.map((c, i) => <div key={lanes[i].key} role="group" aria-label={lanes[i].title}>{c.filter((r) => !r.way).sort((a, b) => g.top.get(a.id)! - g.top.get(b.id)!).map((r) => { const s = r.spots[0], box = { left: x(i), top: y(r.id), width: W }, faint = !lights(r); return r.pile
            ? <Pile key={r.id} r={r} style={box} open={open === r.id} faint={faint} picked={picked} onOpen={() => { setOver(""); setOpen(open === r.id ? "" : r.id); if (r.spots.some((v) => v.id === picked)) onPick(""); }} onOver={setOver} onPick={onPick} />
            : <button key={r.id} type="button" data-card aria-pressed={picked === s.id} onClick={() => onPick(picked === s.id ? "" : s.id)} onPointerEnter={(e) => { if (e.pointerType === "mouse") setOver(s.id); }} onPointerLeave={() => setOver("")} style={{ ...box, height: H }} className={cn("item absolute flex items-center gap-2.5 rounded-lg border bg-surface px-2.5 text-left shadow-btn transition-[opacity,border-color,box-shadow] duration-150 hover:border-ink-3", picked === s.id && "border-brand ring-3 ring-brand/20 hover:border-brand", faint && "opacity-40")}><Body s={s} said={lit?.said.get(s.id)} slim={W < 208} /></button>; })}</div>)}
          <svg aria-hidden width={wide} height={tall} className="pointer-events-none absolute inset-0">{drawn.map(([k, l]) => <g key={k} opacity={lit && !l.lit ? 0.25 : 1} className="transition-opacity duration-150">{l.ends.map(([cx, cy], i) => <circle key={i} cx={cx} cy={cy} r={3.5} fill="var(--surface)" stroke={color(l)} strokeWidth={1.75} />)}</g>)}</svg>
        </div>}
      </div>
    </div>
  );
}
const Face = ({ s, className }: { s: Spot; className: string }) => { const Sign = s.sign; return s.face ? <PlatformTile name={s.face.platform} type={s.face.type} className={className} /> : <span aria-hidden className={cn("grid shrink-0 place-items-center rounded-md", s.hot ? "bg-bad-soft text-bad-ink" : "bg-sunken text-ink-2", className)}>{Sign && <Sign weight="fill" className="size-[56%]" />}</span>; };
const Body = ({ s, said, slim }: { s: Spot; said?: string; slim: boolean }) => <><Face s={s} className="size-8" /><span className="min-w-0 flex-1"><span className="block truncate font-medium leading-snug" title={s.name}>{s.name}</span><span className={cn("block truncate text-sm leading-snug", said ? "text-brand-ink" : "text-ink-2")}>{said ?? s.line ?? s.kind}</span></span>{!slim && s.end}</>;
/** Many of one kind as one card. Opened, it lists them in place. */
function Pile({ r, style, open, faint, picked, onOpen, onOver, onPick }: { r: Row; style: React.CSSProperties; open: boolean; faint: boolean; picked: string; onOpen: () => void; onOver: (id: string) => void; onPick: (id: string) => void }) {
  const [text, setText] = useState(""), hits = r.spots.filter((s) => s.name.toLowerCase().includes(text.trim().toLowerCase())), grave = r.spots.filter((s) => s.hot).length;
  return (
    <div data-card style={{ ...style, height: r.h }} className={cn("absolute rounded-lg border bg-surface transition-[opacity,border-color] duration-150", open ? "z-10 shadow-card" : "pile hover:border-ink-3", faint && "opacity-40")}>
      <button type="button" aria-expanded={open} onClick={onOpen} onPointerEnter={(e) => { if (e.pointerType === "mouse" && !open) onOver(r.id); }} onPointerLeave={() => onOver("")} style={{ height: H - 2 }} className="flex w-full items-center gap-2.5 rounded-lg px-2.5 text-left">
        <Face s={r.spots[0]} className="size-8" /><span className="min-w-0 flex-1"><span className="block truncate font-medium leading-snug">{r.pile}</span><span className="block truncate text-sm leading-snug text-ink-2">{grave ? <span className="text-bad-ink">{int(grave)} critical</span> : r.spots.slice(0, 3).map((s) => s.name).join(", ")}</span></span><ChevronDown aria-hidden className={cn("size-4 shrink-0 text-ink-3 transition-transform duration-200", open && "rotate-180")} />
      </button>
      {open && <div className="border-t">
        {r.spots.length > SHOWN && <label className="flex h-[45px] items-center gap-2 border-b px-3 text-ink-3"><Search aria-hidden className="size-4 shrink-0" /><input aria-label={`Search in ${r.pile}`} value={text} onChange={(e) => setText(e.target.value)} placeholder="Search" className="w-full min-w-0 bg-transparent text-ink outline-none placeholder:text-ink-3" /></label>}
        <ul className="overflow-y-auto p-1" style={{ height: Math.min(r.spots.length, SHOWN) * LINE + 5 }}>{hits.slice(0, 300).map((s) => <li key={s.id}><button type="button" aria-pressed={picked === s.id} onClick={() => onPick(picked === s.id ? "" : s.id)} style={{ height: LINE }} className={cn("flex w-full items-center gap-2 rounded-md px-2 text-left hover:bg-sunken", picked === s.id && "bg-brand-soft text-brand-ink hover:bg-brand-soft")}><span className="min-w-0 flex-1 truncate" title={s.name}>{s.name}</span>{s.hot ? <span aria-label="critical" className="size-2 shrink-0 rounded-full bg-bad" /> : null}</button></li>)}{!hits.length && <li className="px-2 py-2 text-ink-2">None with this name</li>}{hits.length > 300 && <li className="px-2 py-2 text-sm text-ink-3">Search to see the other {int(hits.length - 300)}</li>}</ul>
      </div>}
    </div>
  );
}
/** The strip under the graph: how to read it, or what is chosen. It never covers a card. */
export const Strip = ({ children, stay }: { children: React.ReactNode; /** Stays in sight while something is chosen. */ stay: boolean }) => <footer className={cn("flex min-h-[4.25rem] flex-wrap items-center gap-x-5 gap-y-2.5 border-t bg-surface px-5 py-3", stay && "sticky bottom-0 z-20 max-md:bottom-[calc(3.6rem+env(safe-area-inset-bottom))]")}>{children}</footer>;
export const Key = ({ children, hot, heavy }: { children: React.ReactNode; hot?: boolean; heavy?: boolean }) => <span className="inline-flex items-center gap-2 text-sm text-ink-2"><span aria-hidden className={cn("w-6 rounded-full", heavy ? "h-[3px]" : "h-[1.5px]", hot ? "bg-bad" : "bg-(--wire)")} />{children}</span>;
