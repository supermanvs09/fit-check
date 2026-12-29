"use client";
import { ArrowBendDownRightIcon, EyeIcon, FlagIcon, KeyIcon, LightningIcon, PathIcon, ShieldCheckIcon } from "@phosphor-icons/react";
import { ArrowRight, Check, ChevronLeft, ChevronRight, Circle, Clock, RotateCcw, Scissors } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { dayMonth, plural, time } from "@/lib/format";
import { useNames } from "@/lib/hooks";
import type { Fired, IncidentFull, Move, Possible, SeenMove } from "@/lib/types";
import { PlatformMark, PlatformTile } from "./brand";
import { Detail, lasted, STAGE, Technique, useWidth } from "./incident";
import { Severity } from "./labels";
import { Badge, Button, Dialog, IconButton, Tip } from "./ui";

/**
 * The attack itself, told in chapters: how far the attacker came, and by which attacks. Then what stands open from there
 * and what closes it. Full lines happened. Broken lines did not: they are what usually follows in known cases.
 */

const CHAPTER: Record<number, string> = { 1: "Got in", 2: "Got further", 3: "Became administrator", 4: "Took control of everything", 5: "Took or damaged data" };
type Seen = SeenMove & { events: Fired[] };
type Chapter = { reach: number; from: number; steps: Seen[] };
/** A chapter ends where the attacker can do more than before. Looking around does not take anybody back. */
function chapters(steps: Seen[]): Chapter[] {
  const out: Chapter[] = []; let far = 1;
  steps.forEach((s, i) => { if (s.reach < 5) far = Math.max(far, s.reach || 1); const reach = s.reach === 5 ? 5 : far, last = out.at(-1); if (last?.reach === reach) last.steps.push(s); else out.push({ reach, from: i, steps: [s] }); });
  return out;
}
/** Looking around and hiding gives nothing to hold. */
const QUIET = ["discovery", "reconnaissance", "defense_evasion"];
/** What the attacker had at the end of a chapter: what the strongest of its attacks gave. */
const gained = (c: Chapter) => (c.steps.some((s) => !QUIET.includes(s.stage)) ? c.steps.filter((s) => !QUIET.includes(s.stage)) : c.steps).reduce((a, s) => (s.gain && (s.reach || 1) >= (a?.reach || 0) ? s : a), undefined as Seen | undefined)?.gain;

const STATE: Record<Possible["state"], [string, "good" | "wait" | "bad", string]> = {
  cut: ["Cut off", "good", "Everything that stops this is done"], planned: ["Closed once done", "wait", "A mitigation of this incident stops it, but it still has to be carried out"],
  partly: ["Partly closed", "wait", "Some of what stops this is done or planned, the rest is not"], open: ["Open", "bad", "No mitigation of this incident stops this"],
};
/** Who did it, and to what. */
function where(s: Seen) {
  const a = s.events[0], e = a?.entities ?? {}, to = [...new Set(s.events.map((x) => x.entities?.to ?? x.entities?.target).filter(Boolean))] as string[];
  return { who: a?.actor ?? "", what: to.length > 2 ? `${to[0]} and ${to.length - 1} more` : to.join(", ") || e.user || e.from || "" };
}
const signOf = (m: Move) => (STAGE[m.stage] ?? STAGE[""])[1];
/** One after the other, the first time and when asked for. */
const told = new Set<string>();

const GAP = 34, LEAST = 206;

export function Story({ d }: { d: IncidentFull }) {
  const [room, ref] = useWidth(), [pick, setPick] = useState<string | null>(null), [again, setAgain] = useState(0), [fresh] = useState(() => !told.has(d.id)), [lit, setLit] = useState<Set<string> | null>(null), n = useNames();
  useEffect(() => { told.add(d.id); }, [d.id]);
  const byId = new Map(d.alerts.map((a) => [a.id, a])), steps: Seen[] = d.story.map((s) => ({ ...s, events: s.alerts.map((id) => byId.get(id)).filter((x) => !!x) })), parts = chapters(steps), open = d.state === "open", next = d.next;
  const wide = room >= parts.length * LEAST + (parts.length - 1) * GAP, moves = fresh || again > 0, first = steps[0]?.events[0], last = steps.at(-1)?.events.at(-1), mixed = steps.some((x) => x.platform !== steps[0].platform);
  const late = (i: number): Late => (moves ? { className: "comes", style: { "--late": `${i * (again ? 260 : 60)}ms` } as React.CSSProperties } : { className: "" });
  return (
    <section aria-label="Attack story" className="panel overflow-hidden rounded-lg border bg-surface">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b px-5 py-3.5">
        <div className="min-w-0 flex-1 basis-64"><h2 className="text-md">How the attack went</h2><p className="text-sm text-ink-2">{plural(steps.length, "attack")} in {lasted(d.first_at ?? first?.first_at, d.last_at ?? last?.last_at)}{first && `, ${dayMonth(first.first_at)}`}</p></div>
        <Button size="sm" onClick={() => setAgain(again + 1)}><RotateCcw />Play again</Button>
      </header>
      <div className="bg-canvas px-4 py-5 sm:px-6 sm:py-6">
        <div ref={ref}>
          {room > 0 && <div key={again}>
            <div className={cn(wide ? "flex items-stretch" : "flex flex-col")}>
              {parts.map((c, i) => { const end = i === parts.length - 1, drop = wide ? (parts.length - 1 - i) * 18 : 0; return (
                <div key={c.from} className="contents">
                  {i > 0 && (wide ? <Line style={late(c.from - 0.5)} top={drop + 21} /> : <Drop />)}
                  <Part c={c} end={end} open={open} mixed={mixed} late={late} onPick={setPick} style={{ marginTop: drop }} />
                </div>); })}
            </div>
            {next.length > 0 && <><Drop dashed right={wide} /><Next next={next} steps={steps} open={open} lit={lit} onPick={setPick} late={late} from={steps.length} /></>}
          </div>}
        </div>
      </div>
      {open && next.length > 0 && <Close next={next} steps={steps} onLight={setLit} />}
      {pick && <Look key="look" pick={pick} setPick={setPick} steps={steps} next={next} d={d} platform={n.platform} />}
    </section>
  );
}

/** One chapter: its attacks one below the other, and what the attacker had when it was over. */
function Part({ c, end, open, mixed, late, onPick, style }: { c: Chapter; end: boolean; open: boolean; mixed: boolean; late: (i: number) => Late; onPick: (k: string) => void; style: React.CSSProperties }) {
  const start = c.steps[0].events[0]?.first_at, stop = c.steps.at(-1)!.events.at(-1)?.last_at, had = gained(c), t = late(c.from - 0.3);
  return (
    <section aria-label={CHAPTER[c.reach]} style={{ ...style, ...t.style }} className={cn("flex min-w-0 flex-1 flex-col rounded-lg border bg-surface shadow-card", end && "border-bad/60", t.className)}>
      <header className="px-4 pb-1 pt-3"><h3 className="text-md">{CHAPTER[c.reach]}</h3><p className="num text-sm text-ink-3">{start && time(start)}{start && stop && time(start) !== time(stop) && ` to ${time(stop)}`}</p></header>
      <ol className="px-2 pb-2">
        {c.steps.map((s, k) => { const i = c.from + k, w = where(s), hot = s.events.some((x) => x.severity === "critical"), x = late(i); return (
          <li key={i} style={x.style} className={cn("relative", x.className)}>
            {k < c.steps.length - 1 && <span aria-hidden className="absolute -bottom-2 left-[19px] top-9 w-[1.5px] bg-line-strong" />}
            <button type="button" onClick={() => onPick(`s${i}`)} aria-label={`Step ${i + 1}: ${s.name}${hot ? ", critical" : ""}`} className="item flex w-full min-w-0 items-start gap-3 rounded-md px-2 py-2 text-left transition-colors hover:bg-sunken">
              <span aria-hidden className={cn("num relative z-10 mt-px grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold ring-4 ring-surface", hot ? "bg-bad text-white dark:text-black" : "bg-ink text-surface")}>{i + 1}</span>
              <span className="min-w-0 flex-1"><span className="flex items-start gap-2"><span className="min-w-0 flex-1 font-medium leading-snug">{s.name}</span>{mixed && <PlatformMark name={s.platform} className="mt-0.5 size-4 shrink-0" />}</span>
                {(w.who || w.what) && <span className="mt-0.5 block text-sm leading-snug text-ink-2">{w.who && <span className="wrap-anywhere">{w.who}</span>}{w.who && w.what && <ArrowRight aria-label="to" className="mx-1 inline size-3 text-ink-3" />}{w.what && <span className="inline-block max-w-full wrap-anywhere">{w.what}</span>}</span>}</span>
            </button>
          </li>); })}
      </ol>
      {had && <footer className={cn("mt-auto flex items-start gap-2.5 rounded-b-[11px] border-t px-4 py-3", end ? "border-bad/20 bg-bad-soft text-bad-ink" : "bg-soft")}><KeyIcon aria-hidden className="mt-0.5 size-[18px] shrink-0 opacity-70" /><span className="min-w-0"><span className="block text-sm opacity-80">{end && open ? "Has now" : "Had then"}</span><span className="block font-medium leading-snug">{had}</span></span></footer>}
    </section>
  );
}

type Late = { className: string; style?: React.CSSProperties };
const HEAD = "M1.5 1.5l5 3.5-5 3.5";
/** From one chapter to the next. */
const Line = ({ style, top }: { style: Late; top: number }) => <svg aria-hidden width={GAP} height={10} style={{ ...style.style, marginTop: top }} className={cn("shrink-0 text-ink", style.className)}><path d={`M4 5H${GAP - 7}`} stroke="currentColor" strokeWidth={1.5} /><path d={HEAD} transform={`translate(${GAP - 11} 0)`} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" /></svg>;
/** The same downwards: where chapters stand below each other, and to what may come. */
const Drop = ({ dashed, right }: { dashed?: boolean; right?: boolean }) => <svg aria-hidden width={10} height={30} className={cn("block shrink-0", right ? "ml-auto mr-[26px]" : "ml-[26px]", dashed ? "text-ink-3" : "text-ink")}><path d="M5 3V24" stroke="currentColor" strokeWidth={1.5} strokeDasharray={dashed ? "4 4" : undefined} /><path d={HEAD} transform="translate(10 20) rotate(90)" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" /></svg>;

/** What stands open from here: each way with what usually comes after it, and how far it is closed. */
function Next({ next, steps, open, lit, onPick, late, from }: { next: Possible[]; steps: Seen[]; open: boolean; lit: Set<string> | null; onPick: (k: string) => void; late: (i: number) => Late; from: number }) {
  const ways = next.filter((x) => x.state !== "cut").length;
  return (
    <section aria-label="Possible next attacks" className="@container h-full rounded-lg border border-dashed border-ink-3/70 bg-surface">
      <header className="flex flex-wrap items-baseline gap-x-3 px-5 pb-1 pt-3"><h3 className="text-md">{!open ? "What could have come next" : ways ? "What may come next" : "Every known way further is closed"}</h3><p className="text-sm text-ink-2">Not seen here. It is what usually follows in known attacks.</p></header>
      <ul className="grid gap-x-6 px-3 pb-3 @lg:grid-cols-2 @4xl:grid-cols-[repeat(auto-fit,minmax(13rem,1fr))]">
        {next.map((p, i) => { const cut = p.state === "cut", t = late(from + i * 0.8), [word, tone, why] = STATE[p.state], far = p.from !== steps.length - 1; return (
          <li key={p.key} style={t.style} className={cn("min-w-0", t.className)}>
            <div className={cn("transition-opacity duration-200", lit && !lit.has(p.name) && "opacity-35")}>
              <div className="flex min-h-10 flex-wrap items-center gap-2 px-2 pt-2">{(open || cut) && <Tip text={why}><span><Badge tone={tone}>{word}</Badge></span></Tip>}{far && <span className="text-sm text-ink-3">from step {p.from + 1}</span>}</div>
              <ol>{[p as Move, ...p.then].map((m, k, all) => { const Sign = signOf(m); return (
                <li key={m.key} className="relative">
                  {k < all.length - 1 && <span aria-hidden className="absolute -bottom-1.5 left-[21px] top-9 border-l-[1.5px] border-dashed border-ink-3/70" />}
                  <button type="button" onClick={() => onPick(k ? `n${i}.${k - 1}` : `n${i}`)} className="item flex w-full items-start gap-3 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-sunken">
                    <span aria-hidden className={cn("relative z-10 grid size-7 shrink-0 place-items-center rounded-full border border-dashed bg-surface", cut ? "border-good text-good-ink" : "border-ink-3 text-ink-2")}>{cut && !k ? <Scissors className="size-3.5" /> : <Sign className="size-4" />}</span>
                    <span className={cn("min-w-0 flex-1 pt-1 leading-snug", k ? "text-ink-2" : "font-medium")}>{m.name}</span>
                  </button>
                </li>); })}</ol>
            </div>
          </li>); })}
      </ul>
    </section>
  );
}

/** What to do first: whatever closes the most ways. */
function Close({ next, steps, onLight }: { next: Possible[]; steps: Seen[]; onLight: (v: Set<string> | null) => void }) {
  const all = new Map<string, { text: string; by?: string; todo: boolean; ways: Set<string> }>();
  for (const p of next) if (p.state !== "cut") for (const h of [...p.holds, ...(steps[p.from]?.holds ?? [])]) {
    if (h.state === "done") continue;
    const k = h.by ?? h.text, x = all.get(k) ?? { text: h.text, by: h.by, todo: h.state === "todo", ways: new Set<string>() };
    x.ways.add(p.name); all.set(k, x);
  }
  const open = next.filter((p) => p.state !== "cut").length, first = [...all.values()].sort((a, b) => b.ways.size - a.ways.size || Number(b.todo) - Number(a.todo)).slice(0, 4);
  if (!first.length) return null;
  return (
    <footer className="border-t px-5 py-4">
      <h3 className="flex items-center gap-2 text-md"><ShieldCheckIcon aria-hidden className="size-[18px] text-ink-2" />Do this first</h3>
      <ul className="mt-2 grid gap-x-8 lg:grid-cols-2">{first.map((x) => (
        <li key={x.by ?? x.text} onPointerEnter={() => onLight(x.ways)} onPointerLeave={() => onLight(null)} className="flex items-start gap-3 border-b py-2.5 last:border-0 lg:[&:nth-last-child(2):nth-child(odd)]:border-0">
          <Circle aria-hidden className="mt-0.5 size-[18px] shrink-0 text-ink-3" />
          <span className="min-w-0 flex-1"><span className="block font-medium">{x.by ? x.by.replace(/_/g, " ") : x.text}</span><Tip text={[...x.ways].join(", ")}><span className="text-sm text-ink-2">Holds back {x.ways.size === open ? (open === 1 ? "the way that is open" : `all ${open} ways`) : `${x.ways.size} of ${open} ways`}</span></Tip></span>
          {x.todo ? <Badge tone="wait">In mitigations</Badge> : <Tip text="Your threat detection did not propose this. Do it yourself or add it there."><span><Badge>Not planned yet</Badge></span></Tip>}
        </li>))}</ul>
    </footer>
  );
}

const Head = ({ icon: Sign, children }: { icon: typeof KeyIcon; children: React.ReactNode }) => <h3 className="mb-1.5 flex items-center gap-2 text-sm font-medium text-ink-2"><Sign aria-hidden className="size-4" />{children}</h3>;
/** Everything about one attack, seen or possible. */
function Look({ pick, setPick, steps, next, d, platform }: { pick: string; setPick: (k: string | null) => void; steps: Seen[]; next: Possible[]; d: IncidentFull; platform: (k: string) => string }) {
  const seen = pick[0] === "s", [i, k] = pick.slice(1).split(".").map(Number), s = seen ? steps[i] : null, p = seen ? null : next[i], m: Move | undefined = s ?? (k === undefined ? p! : p?.then[k]);
  const order = [...steps.map((_, x) => `s${x}`), ...next.flatMap((x, y) => [`n${y}`, ...x.then.map((_, z) => `n${y}.${z}`)])], at = order.indexOf(pick), go = (to: number) => setPick(order[to]);
  if (!m) return null;
  const [stage, Sign, sense] = STAGE[m.stage] ?? STAGE[""], before = p && (k === undefined ? steps[p.from] : k ? p.then[k - 1] : p);
  return (
    <Dialog open side onClose={() => setPick(null)} face={<PlatformTile name={m.platform} className="size-12" />} title={m.name} about={seen ? `Step ${i + 1} of ${steps.length}` : "Possible, not seen here"}
      tools={<><IconButton label="Before" disabled={at <= 0} onClick={() => go(at - 1)}><ChevronLeft /></IconButton><IconButton label="Next" disabled={at >= order.length - 1} onClick={() => go(at + 1)}><ChevronRight /></IconButton></>}>
      <div key={pick} className="fade-in space-y-6">
        <div><p className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-ink-2"><Tip text={sense}><span className="inline-flex items-center gap-1.5"><Sign aria-hidden className="size-4" />{stage}</span></Tip><Technique a={{ mitre_id: m.mitre_id, technique: null }} bare /><span className="inline-flex items-center gap-1.5"><PlatformMark name={m.platform} className="size-4" />{platform(m.platform)}</span></p>
          {m.about && <p className="mt-2.5 text-md">{m.about}</p>}</div>
        {before && before.gain && <div><Head icon={PathIcon}>{k === undefined ? "Why it is possible" : "What comes before it"}</Head><p>{k === undefined && `Step ${p!.from + 1}, `}{before.name}. {k === undefined ? "The attacker has now" : "The attacker would then have"}: <span className="font-medium">{before.gain}</span></p></div>}
        {m.gain && <div className={cn("rounded-lg px-4 py-3", seen ? "bg-bad-soft text-bad-ink" : "bg-sunken")}><p className="text-sm opacity-80">{seen ? "What the attacker has now" : "What the attacker would have"}</p><p className="font-medium">{m.gain}</p></div>}
        {m.holds.length > 0 && <div><Head icon={ShieldCheckIcon}>{m.holds.length > 1 ? "What stops it, all of it together" : "What stops it"}</Head><ul className="divide-y rounded-lg border">{m.holds.map((h) => <li key={h.text} className="flex items-start gap-3 px-4 py-2.5"><span aria-hidden className={cn("mt-0.5 grid size-5 shrink-0 place-items-center rounded-full", h.state === "done" ? "bg-good text-white dark:text-black" : "bg-sunken text-ink-3")}>{h.state === "done" ? <Check className="size-3" /> : h.state === "todo" ? <Clock className="size-3" /> : <Circle className="size-2.5" />}</span><span className="min-w-0 flex-1"><span className="block">{h.text}</span>{h.by && <span className="block text-sm text-ink-3">{h.by.replace(/_/g, " ")}</span>}</span>{d.state === "open" || h.state === "done" ? <Badge tone={h.state === "done" ? "good" : h.state === "todo" ? "wait" : "neutral"}>{h.state === "done" ? "Done" : h.state === "todo" ? "To do" : "Not planned"}</Badge> : null}</li>)}</ul></div>}
        {m.watch && <div><Head icon={EyeIcon}>{seen ? "How it shows" : "Watch for this"}</Head><p>{m.watch}</p></div>}
        {p && k === undefined && p.then.length > 0 && <div><Head icon={ArrowBendDownRightIcon}>What usually comes after it</Head><ol className="space-y-1.5">{p.then.map((x, z) => <li key={x.key}><button type="button" onClick={() => setPick(`n${i}.${z}`)} className="font-medium hover:underline">{x.name}</button><span className="block text-sm text-ink-2">{x.gain}</span></li>)}</ol></div>}
        {s && s.events.length > 0 && <div><Head icon={LightningIcon}>{s.events.length > 1 ? `What was seen, ${s.events.length} events` : "What was seen"}</Head><ul className="space-y-3">{s.events.map((a) => <li key={a.id} className="rounded-lg border p-4"><p className="flex items-start justify-between gap-3"><span className="font-medium">{a.rule_name}</span><Severity value={a.severity} /></p><Detail a={a} accounts={d.accounts} names={platform} plain /></li>)}</ul></div>}
        {s && i === steps.length - 1 && next.length > 0 && <Button onClick={() => setPick("n0")} className="w-full"><FlagIcon className="size-4" />See what may come next</Button>}
      </div>
    </Dialog>
  );
}
