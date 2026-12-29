"use client";
import { AnchorIcon, ArrowsClockwiseIcon, ArrowsLeftRightIcon, BinocularsIcon, BroadcastIcon, CrownIcon, DesktopTowerIcon, DoorOpenIcon, ExportIcon, EyeSlashIcon, FireIcon, GlobeSimpleIcon, HammerIcon, KeyIcon, ListMagnifyingGlassIcon, QuestionIcon, TargetIcon, TerminalWindowIcon, TimerIcon, TrayArrowDownIcon, UserFocusIcon, UserIcon, CrosshairIcon, type Icon } from "@phosphor-icons/react";
import { ChevronLeft, ChevronRight, ExternalLink, Pause, Play } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { ago, country, date, dayMonth, plural, time } from "@/lib/format";
import { useGet, useNames } from "@/lib/hooks";
import type { Fired, Hop, Incident, IncidentFull, PageOf, Priority as Prio } from "@/lib/types";
import { PlatformMark } from "./brand";
import { Command } from "./command";
import { Severity, Who } from "./labels";
import { Badge, Button, IconButton, LinkButton, Rows, Tip, type Row } from "./ui";

/** The stages of an attack in the order of MITRE ATT&CK, each with its sign and what it means in plain words. */
export const STAGE: Record<string, [name: string, icon: Icon, about: string]> = {
  reconnaissance: ["Reconnaissance", BinocularsIcon, "Looking at the company from outside"], resource_development: ["Preparation", HammerIcon, "Getting accounts and machines for the attack"], initial_access: ["Initial access", DoorOpenIcon, "Getting in"], execution: ["Execution", TerminalWindowIcon, "Running something of their own"],
  persistence: ["Persistence", AnchorIcon, "Making sure to be able to come back"], privilege_escalation: ["Privilege escalation", CrownIcon, "Getting more rights"], defense_evasion: ["Defence evasion", EyeSlashIcon, "Not being seen"], credential_access: ["Credential access", KeyIcon, "Getting passwords, tokens and keys"], discovery: ["Discovery", ListMagnifyingGlassIcon, "Finding out what is there"],
  lateral_movement: ["Lateral movement", ArrowsLeftRightIcon, "Going from one machine to the next"], collection: ["Collection", TrayArrowDownIcon, "Reading what they came for"], command_and_control: ["Command and control", BroadcastIcon, "Steering it from outside"], exfiltration: ["Exfiltration", ExportIcon, "Taking it away"], impact: ["Impact", FireIcon, "Destroying or locking it"], "": ["Other", QuestionIcon, "Not linked to a stage"],
};
export const STAGES = Object.keys(STAGE);
const GRAVE: Record<Prio, string> = { P1: "bg-bad text-white dark:text-black", P2: "bg-bad-soft text-bad-ink", P3: "bg-wait-soft text-wait-ink", P4: "bg-sunken text-ink-2" }, SAYS: Record<Prio, string> = { P1: "Act now", P2: "Act today", P3: "This week", P4: "When there is time" };
/** How soon somebody has to act. */
export const Priority = ({ value, className }: { value: Prio; className?: string }) => <Tip text={SAYS[value] ?? "Not known"}><span className={cn("num inline-grid h-6 min-w-8 shrink-0 place-items-center rounded-[6px] px-1.5 text-sm font-semibold", GRAVE[value] ?? GRAVE.P4, className)}>{value}</span></Tip>;
export const PRIORITIES: [string, string][] = [["P1", "P1, act now"], ["P2", "P2, act today"], ["P3", "P3, this week"], ["P4", "P4, when there is time"]];

/** The stages an attack went through, small enough for a row in a list. The words say how far it got. */
export function Reached({ stages, className, words = true }: { stages: string[]; className?: string; words?: boolean }) {
  if (!stages.length) return <span className="text-ink-3">Not known</span>;
  const last = STAGE[stages[stages.length - 1]] ?? STAGE[""];
  return (
    <span className={cn("inline-flex max-w-full items-center gap-2.5", className)}>
      <span className="flex items-center" role="img" aria-label={`Went through ${stages.map((s) => (STAGE[s] ?? STAGE[""])[0]).join(", ")}`}>
        {stages.map((s, i) => { const [name, Sign, about] = STAGE[s] ?? STAGE[""]; return <span key={s} className="flex items-center">{i > 0 && <span aria-hidden className="h-px w-1.5 bg-line-strong" />}<Tip text={<><b className="font-semibold">{name}</b><br />{about}</>}><span className={cn("grid size-6 place-items-center rounded-full border bg-surface", i === stages.length - 1 && "border-ink-2 bg-ink text-surface")}><Sign aria-hidden weight={i === stages.length - 1 ? "fill" : "regular"} className="size-3.5" /></span></Tip></span>; })}
      </span>
      {words && <span className="truncate text-sm text-ink-2 max-2xl:hidden">to {last[0].toLowerCase()}</span>}
    </span>
  );
}
export function lasted(from?: string | null, to?: string | null): string {
  if (!from || !to) return "–";
  const m = Math.max(0, Math.round((+new Date(to) - +new Date(from)) / 60_000));
  return m < 1 ? "under a minute" : m < 60 ? `${m} min` : m < 2880 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}` : plural(Math.round(m / 1440), "day");
}
/** Out of ATT&CK's own numbers, the page that explains one. */
const attack = (id: string) => `https://attack.mitre.org/techniques/${id.replace(".", "/")}/`;
export const Technique = ({ a, bare }: { a: Pick<Fired, "mitre_id" | "technique">; bare?: boolean }) => a.mitre_id ? <span className="inline-flex min-w-0 flex-wrap items-center gap-x-2">{!bare && a.technique && <span>{a.technique}</span>}<a href={attack(a.mitre_id)} target="_blank" rel="noreferrer" className="num inline-flex items-center gap-1 text-brand-ink hover:underline">{a.mitre_id}<ExternalLink aria-hidden className="size-3" /></a></span> : <>{a.technique ?? <span className="text-ink-3">–</span>}</>;

/** The width something has now, to draw for exactly that. */
function useWidth() {
  const [w, set] = useState(0), [el, ref] = useState<HTMLElement | null>(null);
  useEffect(() => { if (!el) return; const o = new ResizeObserver(([e]) => set(Math.floor(e.contentRect.width))); o.observe(el); return () => o.disconnect(); }, [el]);
  return [w, ref] as const;
}
const LANE = 88, CARD = 68, GAP = 24;
/** Where every step stands: as far right as it came late, never on top of another one in its lane. */
function lay(lanes: number[], room: number) {
  const put = (w: number, d: number) => { const end = new Map<number, number>(); let x = 0; return lanes.map((l, i) => { x = i ? Math.max(x + d, (end.get(l) ?? -1e9) + GAP) : 0; end.set(l, x + w); return x; }); };
  for (const w of [232, 212, 192, 176, 160, 144]) for (let d = w + 40; d >= w * 0.6; d -= 2) { const xs = put(w, d); if ((xs.at(-1) ?? 0) + w <= room) return { w, xs, wide: Math.max(room, (xs.at(-1) ?? 0) + w) }; }
  const xs = put(160, 100); return { w: 160, xs, wide: (xs.at(-1) ?? 0) + 160 };
}
function plan(steps: Fired[], room: number) {
  const key = (a: Fired) => (STAGE[a.stage] ? a.stage : ""), lanes = STAGES.filter((s) => steps.some((a) => key(a) === s)), of = steps.map((a) => lanes.indexOf(key(a)));
  return { lanes, of, ...lay(of, room) };
}
/** From the middle of one step up or down, round the corner, and into the side of the next. */
function way(x: number, y: number, nx: number, ny: number, w: number) {
  if (y === ny) return `M${x + w} ${y}H${nx - 7}`;
  const cx = x + w / 2, s = ny > y ? 1 : -1, r = Math.min(12, (nx - cx) / 2);
  return `M${cx} ${y + (s * CARD) / 2}V${ny - s * r}Q${cx} ${ny} ${cx + r} ${ny}H${nx - 7}`;
}
/**
 * The attack as it happened. Left to right is the order in time, up and down is the stage of an attack it belongs to,
 * so one look says how it got in, where it went back for more, and how far it came.
 */
/** Stories that were already told: the first time the steps come in one after the other, later they are just there. */
const told = new Set<string>();
export function Story({ steps, at, onAt, accounts }: { steps: Fired[]; at: number; onAt: (i: number) => void; accounts: IncidentFull["accounts"] }) {
  const [room, ref] = useWidth(), [play, setPlay] = useState(false), scroll = useRef<HTMLDivElement>(null), n = useNames();
  const left = 110, { lanes, of, w, xs, wide } = useMemo(() => plan(steps, Math.max(0, room - left - 12)), [steps, room]), tall = lanes.length * LANE, small = room > 0 && room < 640;
  useEffect(() => {
    if (!play) return;
    const t = setTimeout(() => (at >= steps.length - 1 ? setPlay(false) : onAt(at + 1)), 1500);
    return () => clearTimeout(t);
  }, [play, at, steps.length, onAt]);
  useEffect(() => { const el = scroll.current; if (!el || small || !xs.length) return; const x = xs[at] ?? 0; if (x < el.scrollLeft || x + w + left > el.scrollLeft + el.clientWidth) el.scrollTo({ left: Math.max(0, x - 40), behavior: "smooth" }); }, [at, xs, w, small]);
  const story = steps[0]?.id, [fresh] = useState(() => !told.has(String(story)));
  useEffect(() => { if (story !== undefined) told.add(String(story)); }, [story]);
  if (!steps.length) return null;
  const late = (i: number) => ({ "--late": `${Math.min(i * 80, 720)}ms` }) as React.CSSProperties;
  const a = steps[at], go = (i: number) => { setPlay(false); onAt(Math.max(0, Math.min(steps.length - 1, i))); };
  return (
    <section aria-label="Attack story" className="panel overflow-hidden rounded-lg border bg-surface">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b px-5 py-3.5">
        <div className="min-w-0 flex-1 basis-64"><h2 className="text-md">How it went</h2><p className="text-sm text-ink-2">{plural(steps.length, "step")} through {plural(lanes.length, "stage")} in {lasted(steps[0].first_at, steps.at(-1)!.last_at)}, {dayMonth(steps[0].first_at)}</p></div>
        <div className="flex items-center gap-1.5">
          <IconButton label="Step before" disabled={at === 0} onClick={() => go(at - 1)}><ChevronLeft /></IconButton><span className="num min-w-16 text-center text-sm text-ink-2">{at + 1} of {steps.length}</span><IconButton label="Next step" disabled={at === steps.length - 1} onClick={() => go(at + 1)}><ChevronRight /></IconButton>
          <Button size="sm" onClick={() => { if (!play && at === steps.length - 1) onAt(0); setPlay(!play); }}>{play ? <Pause /> : <Play />}{play ? "Pause" : "Play"}</Button>
        </div>
      </header>
      <div ref={ref}>
        {room === 0 ? <div style={{ height: tall }} /> : small ? <Down steps={steps} at={at} onAt={go} /> : (
          <div ref={scroll} className="overflow-x-auto bg-canvas" tabIndex={-1}>
            <div className="relative" style={{ width: wide + left + 12, height: tall }}>
              {lanes.map((s, i) => { const [name, Sign] = STAGE[s]; return (
                <div key={s} className={cn("absolute inset-x-0", i > 0 && "border-t")} style={{ top: i * LANE, height: LANE }}>
                  <div className={cn("sticky left-0 z-10 flex h-full flex-col items-center justify-center gap-1 border-r bg-surface px-2 text-center transition-colors", of[at] === i && "bg-soft")} style={{ width: left - 12 }}><Sign aria-hidden weight={of[at] === i ? "fill" : "regular"} className={cn("size-[18px] shrink-0", of[at] === i ? "text-ink" : "text-ink-3")} /><span className={cn("text-xs leading-[1.05rem]", of[at] === i ? "font-medium" : "text-ink-2")}>{name}</span></div>
                </div>); })}
              <svg aria-hidden width={wide + 12} height={tall} className="pointer-events-none absolute top-0" style={{ left }}>
                <defs>{["on", "off"].map((k) => <marker key={k} id={`arrow-${k}`} viewBox="0 0 8 8" refX="4" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M1 1l5 3-5 3z" fill={k === "on" ? "var(--ink)" : "var(--line-strong)"} /></marker>)}</defs>
                {xs.slice(1).map((x, i) => { const past = !play || i + 1 <= at; return <path key={i} d={way(xs[i], of[i] * LANE + LANE / 2, x, of[i + 1] * LANE + LANE / 2, w)} fill="none" stroke={past ? "var(--ink)" : "var(--line-strong)"} strokeWidth={past ? 1.5 : 1.25} strokeDasharray={past ? undefined : "4 4"} markerEnd={`url(#arrow-${past ? "on" : "off"})`} className={cn(fresh && "comes")} style={late(i + 0.5)} />; })}
              </svg>
              <ol>
                {steps.map((s, i) => { const on = i === at; return (
                  <li key={s.id} className={cn("absolute", fresh && "comes")} style={{ ...late(i), left: left + xs[i], top: of[i] * LANE + (LANE - CARD) / 2, width: w, height: CARD }}>
                    <button type="button" aria-current={on ? "step" : undefined} onClick={() => go(i)} className={cn("lift flex size-full flex-col justify-center rounded-lg border bg-surface px-3 text-left shadow-btn", on ? "border-brand outline-2 outline-brand/25" : play && i > at && "opacity-55")}>
                      <span className="flex w-full items-center gap-1.5 text-sm text-ink-2"><span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: `var(--sev-${s.severity})` }} /><span className="sr-only">{s.severity}</span><span className="num">{time(s.first_at)}</span><span className="min-w-0 truncate text-ink-3">{s.actor ?? ""}</span></span>
                      <span className="line-clamp-2 text-sm font-medium leading-[1.15rem]">{s.rule_name}</span>
                    </button>
                  </li>); })}
              </ol>
            </div>
          </div>)}
      </div>
      <div key={a.id} className="fade-in border-t p-5"><Detail a={a} accounts={accounts} wide names={n.platform} /></div>
    </section>
  );
}
/** The same on a phone: one step under the other. */
function Down({ steps, at, onAt }: { steps: Fired[]; at: number; onAt: (i: number) => void }) {
  return (
    <ol className="max-h-[26rem] overflow-y-auto bg-canvas p-3">
      {steps.map((s, i) => { const [name, Sign] = STAGE[s.stage] ?? STAGE[""], on = i === at; return (
        <li key={s.id} className="relative pb-2 pl-10 last:pb-0"><span aria-hidden className="absolute bottom-0 left-[13px] top-0 w-px bg-line-strong" /><span aria-hidden className={cn("absolute left-0 top-3 grid size-7 place-items-center rounded-full border bg-surface", on && "border-ink bg-ink text-surface")}><Sign className="size-4" /></span>
          <button type="button" aria-current={on ? "step" : undefined} onClick={() => onAt(i)} className={cn("w-full rounded-lg border bg-surface px-3 py-2.5 text-left shadow-btn", on && "border-brand")}><span className="flex items-center gap-1.5 text-sm text-ink-2"><span aria-hidden className="size-2 rounded-full" style={{ background: `var(--sev-${s.severity})` }} /><span className="num">{time(s.first_at)}</span><span className="truncate">{name}</span></span><span className="block font-medium">{s.rule_name}</span></button>
        </li>); })}
    </ol>
  );
}

/** One thing that fired: what it was, who and where, and the proof. */
export function Detail({ a, accounts, wide, names }: { a: Fired; accounts?: IncidentFull["accounts"]; wide?: boolean; names: (k: string) => string }) {
  const e = a.entities ?? {}, who = accounts?.find((x) => x.name === a.actor), [stage, Sign, about] = STAGE[a.stage] ?? STAGE[""];
  const rows: Row[] = [
    ["When", <span key="w" className="num">{date(a.first_at)}, {time(a.first_at)}{a.last_at && time(a.last_at) !== time(a.first_at) && ` to ${time(a.last_at)}`}{a.times > 1 && <span className="text-ink-2">, {plural(a.times, "time")}</span>}</span>, TimerIcon],
    ["Account", a.actor && (who?.record ? <Link key="a" href={`/records/${who.record.id}`} className="break-all font-medium hover:underline">{a.actor}</Link> : <span key="a" className="break-all">{a.actor}</span>), UserIcon],
    ...(e.user ? [["Done to", <span key="u" className="break-all">{e.user}</span>, UserFocusIcon] as Row] : []),
    ...(e.from || e.to ? [["Machine", <span key="m" className="inline-flex flex-wrap items-center gap-1.5">{e.from && <span className="break-all">{e.from}</span>}{e.from && e.to && e.from !== e.to && <span aria-label="to" className="text-ink-3">→</span>}{e.to && e.to !== e.from && <span className="break-all">{e.to}</span>}</span>, DesktopTowerIcon] as Row] : []),
    ...(e.target ? [["Target", <span key="t" className="break-words">{e.target}</span>, TargetIcon] as Row] : []),
    ...(e.ip ? [["Address", <span key="i" className="num">{e.ip}{e.country && <span className="text-ink-2">, {country(e.country)}</span>}</span>, GlobeSimpleIcon] as Row] : []),
    ["Technique", <Technique key="k" a={a} />, CrosshairIcon],
    ["Seen on", <span key="p" className="inline-flex items-center gap-2"><PlatformMark name={a.platform} />{names(a.platform)}</span>, ArrowsClockwiseIcon],
  ];
  return (
    <div className={cn(wide && "grid gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]")}>
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2.5 text-sm text-ink-2"><Tip text={about}><span className="inline-flex items-center gap-1.5"><Sign aria-hidden className="size-4" />{stage}</span></Tip><Severity value={a.severity} /></p>
        {wide && <h3 className="mt-2 text-lg">{a.rule_name}</h3>}
        {a.detail && <p className="mt-3 max-w-prose text-ink-2">{a.detail}</p>}
        {a.command && <div className="mt-4"><p className="text-sm text-ink-2">What was run</p><Command label="command line">{a.command}</Command></div>}
      </div>
      <Rows className={cn("grid-cols-[7.5rem_minmax(0,1fr)] gap-x-4 gap-y-3", !wide && "mt-6 gap-y-4")} items={rows} />
    </div>
  );
}

/** How far from the start each one stands: behind everything it was reached from. A way back does not count. */
export function ranks(moves: { source: string; target: string }[]) {
  const rank = new Map<string, number>(), from = new Map<string, Set<string>>(), to = new Map<string, Set<string>>();
  const before = (a: string, b: string, seen = new Set<string>()): boolean => a === b || (!seen.has(a) && (seen.add(a), [...(from.get(a) ?? [])].some((x) => before(x, b, seen))));
  const push = (k: string, r: number) => { if ((rank.get(k) ?? -1) >= r) return; rank.set(k, r); for (const x of to.get(k) ?? []) push(x, r + 1); };
  for (const { source, target } of moves) {
    if (source === target) continue;
    if (!rank.has(source)) rank.set(source, 0);
    if (before(source, target)) { if (!rank.has(target)) rank.set(target, 0); continue; }
    from.set(target, new Set([...(from.get(target) ?? []), source])); to.set(source, new Set([...(to.get(source) ?? []), target])); push(target, rank.get(source)! + 1);
  }
  return rank;
}
function columns(hops: Hop[]) {
  const rank = ranks(hops), rows = new Map<number, string[]>();
  for (const [k, r] of rank) rows.set(r, [...(rows.get(r) ?? []), k]);
  const far = (h: Hop) => rank.get(h.target)! - rank.get(h.source)!, real = hops.filter((h) => h.source !== h.target);
  return { rank, rows, cols: Math.max(0, ...rank.values()) + 1, deep: Math.max(1, ...[...rows.values()].map((r) => r.length)), over: real.some((h) => far(h) > 1), under: real.some((h) => far(h) < 1) };
}
/** From which machine to which: the machines in the order they were reached, the moves numbered. */
export function Moves({ hops }: { hops: Hop[] }) {
  const [on, setOn] = useState(-1), [room, ref] = useWidth();
  const g = useMemo(() => columns(hops), [hops]);
  const W = 168, H = 60, arc = 74, top = g.over ? arc : 36, foot = g.under ? arc : 36, gap = Math.max(84, Math.min(190, (room - 48 - g.cols * W) / Math.max(1, g.cols - 1))), wide = Math.max(room, g.cols * W + (g.cols - 1) * gap + 48), start = Math.max(24, (wide - g.cols * W - (g.cols - 1) * gap) / 2), tall = top + foot + g.deep * (H + 28) - 28;
  const at = (k: string) => { const r = g.rank.get(k) ?? 0, col = g.rows.get(r) ?? [], i = col.indexOf(k); return { r, x: start + r * (W + gap), y: top + ((g.deep - col.length) / 2 + i) * (H + 28) }; };
  const moves = hops.filter((h) => h.source !== h.target), first = moves[0]?.source, last = moves.at(-1)?.target;
  return (
    <section aria-label="Moves between machines" className="panel overflow-hidden rounded-lg border bg-surface">
      <header className="border-b px-5 py-3.5"><h2 className="text-md">From machine to machine</h2><p className="text-sm text-ink-2">{plural(moves.length, "move")} between {plural(g.rank.size, "machine")}, numbered in the order they happened</p></header>
      <div ref={ref} className="overflow-x-auto bg-canvas max-sm:hidden">
        {room > 0 && <div className="relative" style={{ width: wide, height: tall }}>
          <svg aria-hidden width={wide} height={tall} className="absolute inset-0"><defs>{["on", "off"].map((k) => <marker key={k} id={`move-${k}`} viewBox="0 0 8 8" refX="5" refY="4" markerWidth="8" markerHeight="8" orient="auto"><path d="M1 1l5 3-5 3z" fill={k === "on" ? "var(--brand)" : "var(--ink-3)"} /></marker>)}</defs>
            {moves.map((h, i) => { const { d } = draw(at(h.source), at(h.target), W, H, arc); return <path key={h.id} d={d} fill="none" stroke={on === i ? "var(--brand)" : "var(--ink-3)"} strokeWidth={on === i ? 2.25 : 1.5} opacity={on >= 0 && on !== i ? 0.35 : 1} markerEnd={`url(#move-${on === i ? "on" : "off"})`} className="transition-opacity" />; })}
          </svg>
          {[...g.rank.keys()].map((k) => { const p = at(k); return <div key={k} className={cn("absolute flex items-center gap-2.5 rounded-lg border bg-surface px-3 shadow-btn transition-opacity", on >= 0 && moves[on].source !== k && moves[on].target !== k && "opacity-40")} style={{ left: p.x, top: p.y, width: W, height: H }}><span className={cn("grid size-8 shrink-0 place-items-center rounded-md", k === last ? "bg-bad-soft text-bad-ink" : "bg-sunken text-ink-2")}><DesktopTowerIcon aria-hidden weight="fill" className="size-[18px]" /></span><span className="min-w-0"><span className="block truncate font-medium leading-snug" title={k}>{k}</span><span className="block truncate text-sm leading-snug text-ink-2">{k === first ? "Started here" : k === last ? "Got this far" : "On the way"}</span></span></div>; })}
          {moves.map((h, i) => { const { x, y } = draw(at(h.source), at(h.target), W, H, arc); return <button key={h.id} type="button" aria-label={`Move ${i + 1}, ${h.source} to ${h.target}`} onMouseEnter={() => setOn(i)} onMouseLeave={() => setOn(-1)} onFocus={() => setOn(i)} onBlur={() => setOn(-1)} className={cn("num absolute grid size-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border text-sm font-semibold", on === i ? "border-brand bg-brand text-on-brand" : "border-ink-3 bg-surface")} style={{ left: x, top: y }}>{i + 1}</button>; })}
        </div>}
      </div>
      <ol className="divide-y border-t">{moves.map((h, i) => <li key={h.id} onMouseEnter={() => setOn(i)} onMouseLeave={() => setOn(-1)} className="pick flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3"><span className={cn("num grid size-6 shrink-0 place-items-center rounded-full border text-sm font-semibold", on === i && "border-brand bg-brand text-on-brand")}>{i + 1}</span><span className="num w-12 text-ink-2">{time(h.at)}</span><span className="min-w-0 flex-1 basis-48 font-medium">{h.source} <span aria-label="to" className="text-ink-3">→</span> {h.target}</span><span className="min-w-0 text-ink-2">{h.actor ? <>as {h.actor}</> : "Account not known"}</span>{h.method && <Badge>{h.method}</Badge>}</li>)}</ol>
    </section>
  );
}
type P = { r: number; x: number; y: number };
/** The line of one move, and where its number stands on it. A move past other machines goes over them, one back goes below. */
function draw(a: P, b: P, W: number, H: number, arc: number) {
  const mid = H / 2;
  if (b.r === a.r + 1) { const x1 = a.x + W, x2 = b.x - 6, y1 = a.y + mid, y2 = b.y + mid, c = (x2 - x1) / 2; return { d: `M${x1} ${y1}C${x1 + c} ${y1} ${x2 - c} ${y2} ${x2} ${y2}`, x: (x1 + x2) / 2, y: (y1 + y2) / 2 }; }
  const up = b.r > a.r, x1 = a.x + W * (up ? 0.6 : 0.4), x2 = b.x + W * (up ? 0.4 : 0.6), y1 = a.y + (up ? 0 : H), y2 = b.y + (up ? -6 : H + 6), h = (up ? -1 : 1) * (arc - 6 + (up ? a.y - arc : 0)) * 1.02;
  return { d: `M${x1} ${y1}C${x1} ${y1 + h} ${x2} ${y2 + h} ${x2} ${y2}`, x: (x1 + x2) / 2, y: (y1 + y2) / 2 + h * 0.75 };
}
export const Assigned = ({ to }: { to?: { to: string } | null }) => (to ? <Who value={to.to} /> : <span className="text-ink-3">Nobody yet</span>);

/** On the home page: an attack that is going on comes before everything else. */
export function Ongoing({ urgent }: { urgent: boolean }) {
  const n = useNames(), q = useGet<PageOf<Incident>>(urgent ? "/incidents" : null, { view: "open", page_size: 1 }), r = q.data?.data[0];
  if (r?.priority !== "P1") return null;
  const left = r.actions.all - r.actions.done, last = STAGE[r.stages.at(-1) ?? ""] ?? STAGE[""];
  return (
    <section aria-label="Attack going on" className="panel relative mb-4 flex flex-wrap items-center gap-x-5 gap-y-3 rounded-lg border bg-surface py-4 pl-5 pr-4 md:pl-6">
      <Priority value={r.priority} />
      <div className="min-w-0 flex-1 basis-64"><Link href={`/incidents/${r.id}`} className="block truncate font-semibold hover:underline">{r.title}</Link><p className="truncate text-sm text-ink-2">{r.platforms.map(n.short).join(", ")}, {r.accounts.length ? `${plural(r.accounts.length, "account")}, ` : ""}last activity {ago(r.last_at)}</p></div>
      <dl className="flex gap-x-7 text-sm max-lg:hidden"><div><dt className="text-ink-2">Got as far as</dt><dd>{last[0]}</dd></div><div><dt className="text-ink-2">Mitigations to do</dt><dd>{left} of {r.actions.all}</dd></div><div><dt className="text-ink-2">Assigned to</dt><dd><Assigned to={r.assigned} /></dd></div></dl>
      <LinkButton look="primary" href={`/incidents/${r.id}`}>Open the incident</LinkButton>
    </section>
  );
}
