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
 * The attack itself: what the attacker did, one attack after the other, and from the point they reached the attacks
 * that stand open now. Full lines happened. Broken lines did not: they are what usually follows in known cases.
 */

const GAP = 40, LEAST = 212;
/** How many steps stand in a row. The last row leaves room for what may come, if that costs no further row. */
function fit(steps: number, room: number) {
  const most = Math.max(1, Math.floor((room + GAP) / (LEAST + GAP))), rows = (n: number) => Math.ceil(steps / n), left = (n: number) => n - ((steps - 1) % n) - 1;
  const cols = left(most) < 2 && most > 3 && left(most - 1) >= 2 && rows(most - 1) <= rows(most) + 1 ? most - 1 : most;
  return { cols, w: (room - GAP * (cols - 1)) / cols, beside: left(cols) >= 2, rows: Array.from({ length: rows(cols) }, (_, i) => [i * cols, Math.min(steps, (i + 1) * cols)] as const) };
}

const STATE: Record<Possible["state"], [string, "good" | "wait" | "bad", string]> = {
  cut: ["Cut off", "good", "Everything that stops this is done"], planned: ["Closed once done", "wait", "A mitigation of this incident stops it, but it still has to be carried out"],
  partly: ["Partly closed", "wait", "Some of what stops this is done or planned, the rest is not"], open: ["Open", "bad", "No mitigation of this incident stops this"],
};
type Seen = SeenMove & { events: Fired[] };
/** Who did it, and to what. */
function where(s: Seen) {
  const a = s.events[0], e = a?.entities ?? {}, to = [...new Set(s.events.map((x) => x.entities?.to ?? x.entities?.target).filter(Boolean))] as string[];
  return { who: a?.actor ?? "", what: to.length > 2 ? `${to[0]} and ${to.length - 1} more` : to.join(", ") || e.user || e.from || "" };
}
const signOf = (m: Move) => (STAGE[m.stage] ?? STAGE[""])[1];
/** One after the other, the first time and when asked for. */
const told = new Set<string>();

export function Story({ d }: { d: IncidentFull }) {
  const [room, ref] = useWidth(), [pick, setPick] = useState<string | null>(null), [again, setAgain] = useState(0), [fresh] = useState(() => !told.has(d.id)), n = useNames();
  useEffect(() => { told.add(d.id); }, [d.id]);
  const byId = new Map(d.alerts.map((a) => [a.id, a])), steps: Seen[] = d.story.map((s) => ({ ...s, events: s.alerts.map((id) => byId.get(id)).filter((x) => !!x) })), open = d.state === "open", next = d.next, critical = (s: Seen) => s.events.some((x) => x.severity === "critical");
  const small = room < 620, g = fit(steps.length, small ? 1 : room), moves = fresh || again > 0, first = steps[0]?.events[0], last = steps.at(-1)?.events.at(-1), ways = next.filter((x) => x.state !== "cut").length;
  const late = (i: number) => (moves ? { className: "comes", style: { "--late": `${i * (again ? 260 : 70)}ms` } as React.CSSProperties } : { className: "", style: undefined });
  const Node = (s: Seen, i: number) => {
    const Sign = signOf(s), end = i === steps.length - 1, w = where(s), t = late(i);
    return (
      <button key={i} type="button" onClick={() => setPick(`s${i}`)} aria-label={`Step ${i + 1}: ${s.name}${critical(s) ? ", critical" : ""}`} style={{ ...t.style, width: small ? undefined : g.w }} className={cn("lift relative flex min-w-0 flex-col self-stretch rounded-lg border bg-surface text-left shadow-btn max-sm:w-full", end && "border-bad/55", t.className)}>
        <span className="flex w-full items-start gap-3 px-3.5 pt-3.5">
          <span className={cn("face grid size-9 shrink-0 place-items-center rounded-md", end ? "bg-bad text-white dark:text-black" : critical(s) ? "bg-bad-soft text-bad-ink" : "bg-sunken text-ink-2")}><Sign aria-hidden weight={end ? "fill" : "regular"} className="size-[19px]" /></span>
          <span className="min-w-0 flex-1"><span className="line-clamp-2 text-md font-semibold leading-snug">{s.name}</span><span className="num block truncate text-sm text-ink-3">{s.events[0] && time(s.events[0].first_at)}{s.events.length > 1 && `, ${s.events.length} times`}</span></span>
          {steps.some((x) => x.platform !== s.platform) && <PlatformMark name={s.platform} className="mt-0.5 size-4 shrink-0" />}
        </span>
        <span className="mt-2.5 block w-full min-w-0 px-3.5 pb-3 text-sm text-ink-2">{w.who && <span className="block truncate" title={w.who}>{w.who}</span>}{w.what && <span className="flex items-center gap-1"><ArrowRight aria-hidden className="size-3.5 shrink-0 text-ink-3" /><span className="truncate" title={w.what}>{w.what}</span></span>}</span>
        {s.gain && <span className={cn("mt-auto flex w-full items-start gap-2 rounded-b-[11px] border-t px-3.5 py-2 text-sm", end ? "border-bad/20 bg-bad-soft text-bad-ink" : "bg-soft")}><KeyIcon aria-label="Has now" className="mt-0.5 size-4 shrink-0 opacity-70" /><span className="line-clamp-2">{s.gain}</span></span>}
      </button>);
  };
  const After = next.length > 0 && <Next key="next" next={next} steps={steps} open={open} onPick={(k) => setPick(k)} late={late} from={steps.length} beside={!small && g.beside} />;
  return (
    <section aria-label="Attack story" className="panel overflow-hidden rounded-lg border bg-surface">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b px-5 py-3.5">
        <div className="min-w-0 flex-1 basis-64"><h2 className="text-md">How the attack went</h2><p className="text-sm text-ink-2">{plural(steps.length, "attack")} in {lasted(d.first_at ?? first?.first_at, d.last_at ?? last?.last_at)}{first && `, ${dayMonth(first.first_at)}`}{next.length > 0 && open && <>, then {ways ? <span className="font-medium text-bad-ink">{plural(ways, "way")} further</span> : "every known way further is cut off"}</>}</p></div>
        <div className="flex items-center gap-x-5 gap-y-1 text-sm text-ink-2 max-sm:hidden"><span className="inline-flex items-center gap-2"><span aria-hidden className="w-6 border-t-[1.5px] border-ink" />Happened</span>{next.length > 0 && <span className="inline-flex items-center gap-2"><span aria-hidden className="w-6 border-t-[1.5px] border-dashed border-ink-3" />Possible</span>}</div>
        <Button size="sm" onClick={() => setAgain(again + 1)}><RotateCcw />Play again</Button>
      </header>
      <div className="bg-canvas px-4 py-5 sm:px-6">
        <div ref={ref}>
          {room > 0 && <div key={again}>
            {g.rows.map(([from, to], r) => {
              const end = r === g.rows.length - 1;
              return (
                <div key={r}>
                  {r > 0 && (small ? <Drop /> : <Turn room={room} w={g.w} style={late(from - 0.5)} />)}
                  <div className="flex items-start">
                    {steps.slice(from, to).map((s, k) => <div key={k} className={cn("contents")}>{k > 0 && <Line style={late(from + k - 0.5)} />}<div className={cn("flex self-stretch max-sm:w-full", end && g.beside && "self-start")}>{Node(s, from + k)}</div></div>)}
                    {end && !small && g.beside && After && <><Line dashed style={late(steps.length - 0.5)} /><div className="min-w-0 flex-1">{After}</div></>}
                  </div>
                </div>);
            })}
            {(small || !g.beside) && After && <><Drop dashed at={small ? undefined : ((steps.length - 1) % g.cols) * (g.w + GAP) + g.w / 2} />{After}</>}
          </div>}
        </div>
      </div>
      {open && next.length > 0 && <Close next={next} steps={steps} />}
      {pick && <Look key="look" pick={pick} setPick={setPick} steps={steps} next={next} d={d} platform={n.platform} />}
    </section>
  );
}

type Late = { className: string; style?: React.CSSProperties };
const HEAD = "M1.5 1.5l5 3.5-5 3.5";
/** From one step to the next one in the row. */
const Line = ({ dashed, style }: { dashed?: boolean; style: Late }) => <svg aria-hidden width={GAP} height={10} style={style.style} className={cn("mt-[27px] shrink-0", dashed ? "text-ink-3" : "text-ink", style.className)}><path d={`M3 5H${GAP - 6}`} stroke="currentColor" strokeWidth={1.5} strokeDasharray={dashed ? "4 4" : undefined} /><path d={HEAD} transform={`translate(${GAP - 10} 0)`} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" /></svg>;
/** From the end of a row to the start of the one below. */
function Turn({ room, w, style }: { room: number; w: number; style: Late }) {
  const a = room - w / 2, b = w / 2, r = 10;
  return <svg aria-hidden width={room} height={40} style={style.style} className={cn("block text-ink", style.className)}><path d={`M${a} 3V${20 - r}Q${a} 20 ${a - r} 20H${b + r}Q${b} 20 ${b} ${20 + r}V35`} fill="none" stroke="currentColor" strokeWidth={1.5} /><path d={HEAD} transform={`translate(${b + 5} 29) rotate(90)`} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" /></svg>;
}
const Drop = ({ dashed, at }: { dashed?: boolean; at?: number }) => <svg aria-hidden width={10} height={30} style={{ marginLeft: at === undefined ? 27 : at - 5 }} className={cn("block", dashed ? "text-ink-3" : "text-ink")}><path d="M5 3V24" stroke="currentColor" strokeWidth={1.5} strokeDasharray={dashed ? "4 4" : undefined} /><path d={HEAD} transform="translate(10 20) rotate(90)" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" /></svg>;

/** What stands open from here: each way with what usually comes after it. */
function Next({ next, steps, open, onPick, late, from, beside }: { next: Possible[]; steps: Seen[]; open: boolean; onPick: (k: string) => void; late: (i: number) => Late; from: number; beside: boolean }) {
  const Box = (m: Move, k: string, lead: boolean, cut: boolean) => { const Sign = signOf(m); return (
    <button key={k} type="button" onClick={() => onPick(k)} className={cn("lift flex min-w-0 items-center gap-2.5 rounded-md border border-dashed border-ink-3/60 bg-surface px-3 py-2 text-left", lead ? "basis-full @2xl:basis-auto" : "@max-2xl:hidden", cut && "opacity-60")}>
      <Sign aria-hidden className="size-[18px] shrink-0 text-ink-2" /><span className="min-w-0 flex-1"><span className={cn("line-clamp-2 leading-snug", lead ? "font-medium" : "text-sm")}>{m.name}</span></span>
    </button>); };
  return (
    <section aria-label="Possible next attacks" className={cn("@container rounded-lg border bg-surface", beside && "min-h-full")}>
      <header className="flex flex-wrap items-baseline gap-x-2.5 px-4 pb-1 pt-3"><h3 className="text-md">{open ? "Possible next" : "What could have come next"}</h3><p className="text-sm text-ink-2">Not seen here. It is what usually follows in known attacks.</p></header>
      <ol className="pb-2 pr-3">
        {next.map((p, i) => { const cut = p.state === "cut", t = late(from + i * 0.8), [word, tone, why] = STATE[p.state], elsewhere = p.from !== steps.length - 1; return (
          <li key={p.key} style={t.style} className={cn("relative py-1.5 pl-11", t.className)}>
            <span aria-hidden className={cn("absolute left-5 top-0 h-1/2 w-5 rounded-bl-lg border-b-[1.5px] border-l-[1.5px] border-dashed", cut ? "border-good" : "border-ink-3/70")} />{i < next.length - 1 && <span aria-hidden className="absolute bottom-0 left-5 top-1/2 border-l-[1.5px] border-dashed border-ink-3/70" />}
            {cut && <span aria-hidden className="absolute left-[22px] top-1/2 grid size-5 -translate-y-1/2 place-items-center rounded-full bg-good text-white dark:text-black"><Scissors className="size-3" /></span>}
            <div className="flex flex-wrap items-center gap-2 @2xl:grid @2xl:grid-cols-[minmax(0,1.15fr)_1rem_minmax(0,1fr)_1rem_minmax(0,1fr)_6.75rem]">
              {Box(p, `n${i}`, true, cut)}
              {p.then.map((m, k) => <div key={m.key} className="contents"><ArrowRight aria-hidden className={cn("size-4 shrink-0 text-ink-3 @max-2xl:hidden", cut && "opacity-60")} />{Box(m, `n${i}.${k}`, false, cut)}</div>)}
              {(open || cut) && <Tip text={why}><span className="shrink-0 @2xl:col-start-6 @2xl:justify-self-end"><Badge tone={tone}>{word}</Badge></span></Tip>}
            </div>
            <p className="mt-1 text-sm text-ink-3 empty:hidden">{elsewhere && <span>Opened by step {p.from + 1}, {steps[p.from]?.name}. </span>}{p.then.length > 0 && <span className="@2xl:hidden">Then {p.then.map((m) => m.name).join(", ")}</span>}</p>
          </li>); })}
      </ol>
    </section>
  );
}

/** What to do first: whatever closes the most ways. */
function Close({ next, steps }: { next: Possible[]; steps: Seen[] }) {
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
        <li key={x.by ?? x.text} className="flex items-start gap-3 border-b py-2.5 last:border-0 lg:[&:nth-last-child(2):nth-child(odd)]:border-0">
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
