"use client";
import { ArrowBendDownRightIcon, DesktopTowerIcon, EyeIcon, GlobeSimpleIcon, KeyIcon, LightningIcon, PlayIcon, ShieldCheckIcon, StopIcon, TargetIcon, UserIcon, type Icon } from "@phosphor-icons/react";
import { ArrowRight, Check, ChevronLeft, ChevronRight, Circle, Clock, Scissors } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { country, dayMonth, plural, time } from "@/lib/format";
import { useNames, useParam, useWidth } from "@/lib/hooks";
import type { Fired, IncidentFull, Move, Possible, SeenMove } from "@/lib/types";
import { PlatformMark, PlatformTile } from "./brand";
import { Command } from "./command";
import { lasted, STAGE, Technique } from "./incident";
import { Severity } from "./labels";
import { Flow } from "./flow";
import { Badge, Button, Dialog, IconButton, Segmented, Tip } from "./ui";

/**
 * The attack itself, one step at a time: how far it came, the chain of attacks, and beside it the chosen one drawn with
 * who did it to what. Full lines happened. Broken lines did not: they are what usually follows in known cases.
 */

export const FAR: [reach: number, title: string][] = [[1, "Got in"], [2, "Got further"], [3, "Administrator"], [4, "Full control"], [5, "Damage"]];
export type Seen = SeenMove & { events: Fired[] };
const STATE: Record<Possible["state"], [string, "good" | "wait" | "bad", string]> = {
  cut: ["Cut off", "good", "Everything that stops this is done"], planned: ["Closed once done", "wait", "A mitigation of this incident stops it, but it still has to be carried out"],
  partly: ["Partly closed", "wait", "Some of what stops this is done or planned, the rest is not"], open: ["Open", "bad", "No mitigation of this incident stops this"],
};
const uniq = (l: (string | null | undefined)[]) => [...new Set(l.filter(Boolean))] as string[];
export const hot = (s: Seen) => s.events.some((x) => x.severity === "critical");
const signOf = (m: Move) => (STAGE[m.stage] ?? STAGE[""])[1];
export const Mark = ({ m, className }: { m: Move; className: string }) => { const S = (STAGE[m.stage] ?? STAGE[""])[1]; return <S aria-hidden className={className} />; };
/** Who did it, and to what. */
export function where(s: Seen) {
  const to = uniq(s.events.map((x) => x.entities?.to ?? x.entities?.target)), e = s.events[0]?.entities ?? {};
  return { who: s.events[0]?.actor ?? "", what: to.length > 2 ? `${to[0]} and ${to.length - 1} more` : to.join(", ") || e.user || e.from || "" };
}
/** The steps with the events behind them. */
export function stepsOf(d: IncidentFull): Seen[] {
  const byId = new Map(d.alerts.map((a) => [a.id, a]));
  return d.story.map((s) => ({ ...s, events: s.alerts.map((id) => byId.get(id)).filter((x) => !!x) }));
}
/** The incident in two sentences, made only of what was seen. */
export function Told({ d }: { d: IncidentFull }) {
  const steps = stepsOf(d), a = steps[0], z = steps.at(-1); if (!a || !z) return null;
  const e = a.events[0]?.entities ?? {}, from = e.ip ?? e.from, by = z.events.at(-1)?.actor, on = where(z).what;
  return <p className="max-w-[70ch] text-pretty">Started with <b className="font-semibold">{a.name}</b>{from && <> from {from}{e.country && `, ${country(e.country)}`}</>}.{steps.length > 1 && <> {lasted(d.first_at, d.last_at).replace(/^under/, "Under")} later the last step was <b className="font-semibold">{z.name}</b>{by && <> by {by}</>}{on && on !== by && <> on {on}</>}.</>}</p>;
}

export function Story({ d }: { d: IncidentFull }) {
  const [room, ref] = useWidth(), [way, setWay] = useParam("story", "graph"), steps = stepsOf(d), next = d.next, open = d.state === "open", graph = way !== "steps" && room >= 620, beside = room >= 780 && !graph;
  const [pick, setPick] = useState(`s${steps.length - 1}`), [play, setPlay] = useState(-1), [side, setSide] = useState(false), [lit, setLit] = useState<Set<string> | null>(null), list = useRef<HTMLDivElement>(null);
  const order = [...steps.map((_, i) => `s${i}`), ...next.map((_, i) => `n${i}`)], at = order.indexOf(pick.split(".")[0]);
  const choose = (k: string) => { setPlay(-1); setPick(k); if (!beside) setSide(true); };
  useEffect(() => {
    if (play < 0) return;
    const t = setTimeout(() => { if (play + 1 >= steps.length) return setPlay(-1); setPlay(play + 1); setPick(`s${play + 1}`); }, graph ? 1100 : 2200);
    return () => clearTimeout(t);
  }, [play, graph, steps.length]);
  const keys = (e: React.KeyboardEvent) => {
    const to = order[at + (e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0)]; if (!to || to === order[at]) return;
    e.preventDefault(); setPlay(-1); setPick(to); list.current?.querySelector<HTMLElement>(`[data-k="${to}"]`)?.focus();
  };
  const view = { d, steps, next, pick, order, setPick: (k: string) => { setPlay(-1); setPick(k); } }, top = Math.max(...steps.map((s) => s.reach || 1)), [ci, ck] = pick.slice(1).split(".").map(Number), chosen: Move | undefined = pick[0] === "s" ? steps[ci] : ck === undefined ? next[ci] : next[ci]?.then[ck];
  return (
    <section aria-label="MITRE attack map" ref={ref} className="panel overflow-clip rounded-lg border bg-surface">
      <header className={cn("flex flex-wrap items-center gap-x-3 gap-y-3 px-5 py-4 sm:px-6", graph && "border-b")}>
        <div className="min-w-0 flex-1 basis-56"><h2 className="text-md">{graph ? "MITRE attack map" : "How far the attack came"}</h2><p className="text-sm text-ink-2">{plural(steps.length, "step")} in {lasted(d.first_at, d.last_at)}{d.first_at && `, ${dayMonth(d.first_at)}`}{graph && `. Came to stage ${top} of 5`}</p></div>
        {room >= 620 && steps.length > 1 && (graph || beside) && <Button size="sm" aria-pressed={play >= 0} onClick={() => { if (play >= 0) return setPlay(-1); setPick("s0"); setPlay(0); }}>{play >= 0 ? <StopIcon weight="fill" /> : <PlayIcon weight="fill" />}{play >= 0 ? "Stop" : "Play it"}</Button>}
        {room >= 620 && <Segmented label="How to show it" value={way} onChange={(v) => { setPlay(-1); setWay(v); }} items={[{ key: "graph", label: "Graph" }, { key: "steps", label: "Step by step" }]} />}
      </header>
      {graph ? <Flow steps={steps} next={next} open={open} room={room} picked={side ? pick : ""} now={play} lit={lit} onPick={choose} /> : <>
        <Far steps={steps} now={pick[0] === "s" ? steps[Number(pick.slice(1))]?.reach : 0} wide={room >= 620} onPick={(i) => choose(`s${i}`)} />
        <div className={cn("border-t", beside && "grid grid-cols-[minmax(19rem,24rem)_minmax(0,1fr)]")}>
          <div ref={list} onKeyDown={keys} className={cn("bg-canvas px-3 py-4", beside && "border-r")}>
            <h3 className="px-3 pb-1.5 text-sm font-medium text-ink-2">What happened</h3>
            <ol>{steps.map((s, i) => <Row key={i} k={`s${i}`} on={beside && pick === `s${i}`} last={i === steps.length - 1 && !next.length} onPick={choose} sign={signOf(s)} hot={hot(s)} name={s.name} line={<Line w={where(s)} />} end={s.events[0]?.first_at && <span className="num text-sm text-ink-3">{time(s.events[0].first_at)}</span>} label={`Step ${i + 1}:`} />)}</ol>
            {next.length > 0 && <>
              <div className="relative"><span aria-hidden className="absolute inset-y-0 left-[31px] border-l-2 border-dashed border-ink-3/60" /><h3 className="py-2.5 pl-12 pr-3 text-sm font-medium text-ink-2"><Tip text="Not seen here. It is what usually follows after these steps in known attacks."><span>{whatNext(next, open)}</span></Tip></h3></div>
              <ol>{next.map((p, i) => <Row key={p.key} k={`n${i}`} on={beside && pick.split(".")[0] === `n${i}`} last={i === next.length - 1} dashed cut={p.state === "cut"} faint={Boolean(lit && !lit.has(p.name))} onPick={choose} sign={signOf(p)} name={p.name} line={<Way p={p} open={open} />} end={null} label="Possible next:" />)}</ol>
            </>}
          </div>
          {beside && <div className="min-w-0"><div className="sticky top-0"><Stage key={pick} {...view} /></div></div>}
        </div>
      </>}
      {open && next.length > 0 && <Close next={next} steps={steps} onLight={setLit} />}
      {side && !beside && <Dialog open side onClose={() => setSide(false)} face={chosen && <span aria-hidden className={cn("grid size-12 shrink-0 place-items-center rounded-lg", pick[0] === "n" ? "border border-dashed border-ink-3 bg-surface text-ink-2" : hot(chosen as Seen) ? "bg-bad text-white dark:text-black" : "bg-ink text-surface")}><Mark m={chosen} className="size-6" /></span>} title={chosen?.name ?? ""} about={pick[0] === "s" ? `Step ${at + 1} of ${steps.length}, ${d.id}` : "Possible, not seen here"}><div className="-mx-5 sm:-mx-6"><Stage key={pick} {...view} bare /></div></Dialog>}
    </section>
  );
}
export const whatNext = (next: Possible[], open: boolean) => (!open ? "What could have come next" : next.every((x) => x.state === "cut") ? "Every known way further is closed" : next.length > 1 ? "What may come next, one of these" : "What may come next");
/** How open a way still is. */
export const Way = ({ p, open }: { p: Possible; open: boolean }) => { const [word, tone] = STATE[p.state]; return open || p.state === "cut" ? <span className="inline-flex max-w-full items-center gap-2"><span aria-hidden className={cn("size-2 shrink-0 rounded-full", tone === "good" ? "bg-good" : tone === "bad" ? "bg-bad" : "bg-wait")} /><span className="truncate">{word}</span></span> : <>{(STAGE[p.stage] ?? STAGE[""])[0]}</>; };

/** Five marks every attack is measured against, so that two incidents can be compared at a glance. */
function Far({ steps, now, wide, onPick }: { steps: Seen[]; now?: number; wide: boolean; onPick: (i: number) => void }) {
  const first = new Map<number, number>(); let top = 0;
  steps.forEach((s, i) => { const r = s.reach || 1; if (!first.has(r)) first.set(r, i); top = Math.max(top, r); });
  if (!wide) return (
    <div className="px-5 pb-4"><div aria-hidden className="grid grid-cols-5 gap-1.5">{FAR.map(([r]) => <span key={r} className={cn("h-1.5 rounded-full", first.has(r) ? "bg-bad" : "bg-sunken")} />)}</div><p className="mt-2 font-medium">{FAR[top - 1]?.[1]}<span className="font-normal text-ink-2">, stage {top} of 5</span></p></div>
  );
  return (
    <ol aria-label="How far the attack came" className="grid grid-cols-5 px-5 pb-5 sm:px-6">
      {FAR.map(([r, title], k) => { const i = first.get(r), seen = i !== undefined, start = seen && steps[i].events[0]?.first_at, mark = (
        <><span className={cn("relative z-10 grid size-5 place-items-center rounded-full border-2 transition-shadow", seen ? "border-bad bg-bad text-white dark:text-black" : "border-line-strong bg-surface", now === r && "ring-4 ring-bad/20")}>{seen && <Check aria-hidden className="size-3" strokeWidth={3} />}</span>
          <span className={cn("mt-2 block font-medium", !seen && "text-ink-3")}>{title}</span><span className="num block text-sm text-ink-3">{seen ? start && time(start) : r > top ? "Not reached" : "Not seen"}</span></>); return (
        <li key={r} className="relative">
          {k < 4 && <span aria-hidden className={cn("absolute left-5 right-0 top-[9px] border-t-2", r < top ? "border-bad" : "border-dashed border-line-strong")} />}
          {seen ? <button type="button" onClick={() => onPick(i)} className="item block text-left hover:[&>span:nth-child(2)]:underline">{mark}</button> : <div>{mark}</div>}
        </li>); })}
    </ol>
  );
}

export const Line = ({ w }: { w: { who: string; what: string } }) => <>{w.who}{w.who && w.what && w.what !== w.who && <ArrowRight aria-label="to" className="mx-1 inline size-3 text-ink-3" />}{w.what !== w.who && w.what}</>;
/** One link of the chain. */
function Row({ k, on, last, dashed, cut, faint, hot: red, sign: Sign, name, line, end, label, onPick }: { k: string; on: boolean; last: boolean; dashed?: boolean; cut?: boolean; faint?: boolean; hot?: boolean; sign: Icon; name: string; line: React.ReactNode; end: React.ReactNode; label: string; onPick: (k: string) => void }) {
  return (
    <li className={cn("relative", dashed && "pl-9")}>
      {dashed ? <><span aria-hidden className={cn("absolute left-[31px] top-0 border-l-2 border-dashed border-ink-3/60", last ? "h-8" : "bottom-0")} /><span aria-hidden className="absolute left-[33px] top-[31px] w-4 border-t-2 border-dashed border-ink-3/60" /></> : !last && <span aria-hidden className="absolute -bottom-2 left-[31px] top-9 border-l-2 border-line-strong" />}
      <button type="button" data-k={k} aria-current={on || undefined} onClick={() => onPick(k)} className={cn("item flex w-full items-center gap-3.5 rounded-lg border px-3 py-2.5 text-left transition-[background-color,border-color,opacity] duration-200", faint && "opacity-40", on ? "border-line bg-surface shadow-card" : "border-transparent hover:bg-sunken")}>
        <span aria-hidden className={cn("relative z-10 grid size-10 shrink-0 place-items-center rounded-full border-2", dashed ? cn("border-dashed bg-surface", cut ? "border-good text-good-ink" : "border-ink-3/70 text-ink-2") : red ? "border-bad bg-bad text-white dark:text-black" : "border-ink bg-ink text-surface")}>{cut ? <Scissors className="size-4" /> : <Sign className="size-5" />}</span>
        <span className="min-w-0 flex-1"><span className="flex items-baseline gap-2"><span className={cn("min-w-0 flex-1 truncate font-medium", dashed && "text-ink")} title={name}><span className="sr-only">{label} </span>{name}</span><span className="shrink-0">{end}</span></span><span className="block truncate text-sm text-ink-2">{line}</span></span>
      </button>
    </li>
  );
}

const ADDRESS = /^[\d.]+$|^[0-9a-f:]+:[0-9a-f:]*$/i;
/** One side of the picture. */
function Thing({ sign: Sign, face, name, line, bad }: { sign: Icon; face?: { platform: string; type: string } | null; name: string; line?: React.ReactNode; bad?: boolean }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col items-center text-center">
      {face ? <PlatformTile name={face.platform} type={face.type} className="size-14 rounded-[14px]" /> : <span aria-hidden className={cn("grid size-14 shrink-0 place-items-center rounded-[14px] border bg-surface shadow-btn", bad ? "text-bad-ink" : "text-ink-2")}><Sign className="size-7" /></span>}
      <span className="mt-2.5 block max-w-full font-medium leading-snug wrap-anywhere">{name}</span>{line && <span className="block max-w-full text-sm leading-snug text-ink-2 wrap-anywhere">{line}</span>}
    </div>
  );
}
/** Who did it, how, and to what: all three out of the events. */
function Drawn({ s, d }: { s: Seen; d: IncidentFull }) {
  const a = s.events[0]; if (!a) return null;
  const e = a.entities ?? {}, who = a.actor ?? e.ip ?? e.from ?? "Not known", rec = d.accounts.find((x) => x.name === a.actor)?.record, times = s.events.reduce((n, x) => n + x.times, 0), red = hot(s);
  const spots = uniq(s.events.map((x) => x.entities?.to)), from = uniq([e.from && e.from !== who ? e.from : null, e.ip !== who ? e.ip : null, e.country && country(e.country)]).join(", ");
  const user = e.user && e.user !== who ? e.user : null, targets = user ? [user] : spots.length ? spots : uniq(s.events.map((x) => x.entities?.target)), known = user ? d.accounts.find((x) => x.name === user)?.record : null;
  return (
    <div className="flex items-start gap-2 border-y bg-canvas px-5 py-7">
      <Thing sign={ADDRESS.test(who) ? GlobeSimpleIcon : UserIcon} face={rec && rec.sure ? { platform: rec.platform, type: rec.type } : null} name={who} line={from && `from ${from}`} />
      <div className={cn("relative mt-1 flex w-[34%] max-w-56 shrink-0 flex-col items-center", red ? "text-bad" : "text-ink")}>
        <svg aria-hidden viewBox="0 0 200 48" preserveAspectRatio="none" className="absolute inset-x-0 top-0 h-12 w-full"><path pathLength={1} d="M0 24H200" stroke="currentColor" strokeWidth={2} vectorEffect="non-scaling-stroke" className="drawn" /></svg>
        <svg aria-hidden viewBox="0 0 10 14" className="absolute -right-px top-[17px] h-3.5 w-2.5"><path d="M1.5 1.5L8 7L1.5 12.5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" /></svg>
        <span className={cn("relative grid size-12 place-items-center rounded-full ring-8 ring-canvas", red ? "bg-bad text-white dark:text-black" : "bg-ink text-surface")}><Mark m={s} className="size-6" /></span>
        <span className="mt-3.5 text-center text-sm leading-snug text-ink-2">{times > 1 ? plural(times, "time") : "Once"}{a.first_at && <span className="num block">{time(a.first_at)}{s.events.at(-1)?.last_at && time(s.events.at(-1)!.last_at!) !== time(a.first_at) && ` to ${time(s.events.at(-1)!.last_at!)}`}</span>}</span>
      </div>
      {targets.length ? <Thing sign={user ? UserIcon : spots.length ? DesktopTowerIcon : TargetIcon} face={known?.sure ? { platform: known.platform, type: known.type } : null} name={targets.length > 3 ? `${targets.slice(0, 2).join(", ")} and ${targets.length - 2} more` : targets.join(", ")} line={user && spots.length ? `on ${spots.join(", ")}` : undefined} bad={red} /> : <Thing sign={TargetIcon} name="Target not told" />}
    </div>
  );
}
/** What would come, one after the other. Nothing of it was seen. */
function Ahead({ p, i, on, onPick }: { p: Possible; i: number; on: number; onPick: (k: string) => void }) {
  return (
    <ol className="flex items-start border-y bg-canvas px-4 py-7">{[p as Move, ...p.then].map((m, k) => (
      <li key={m.key} className="relative flex min-w-0 flex-1 flex-col items-center px-1.5 text-center">
        {k > 0 && <span aria-hidden className="absolute left-[calc(-50%+2.1rem)] right-[calc(50%+2.1rem)] top-6 border-t-2 border-dashed border-ink-3/60" />}
        <button type="button" aria-current={on === k || undefined} onClick={() => onPick(k ? `n${i}.${k - 1}` : `n${i}`)} className="item group relative flex max-w-full flex-col items-center"><span aria-hidden className={cn("grid size-12 place-items-center rounded-full border-2 border-dashed bg-surface ring-8 ring-canvas transition-colors", on === k ? "border-solid border-ink text-ink" : "border-ink-3/70 text-ink-2 group-hover:border-ink")}><Mark m={m} className="size-6" /></span><span className={cn("mt-3.5 text-sm leading-snug", on === k ? "font-semibold" : "text-ink-2 group-hover:text-ink")}>{m.name}</span></button>
      </li>))}</ol>
  );
}

const Head = ({ icon: Sign, children }: { icon: Icon; children: React.ReactNode }) => <h4 className="mb-2 flex items-center gap-2 text-sm font-medium text-ink-2"><Sign aria-hidden className="size-4" />{children}</h4>;
type View = { /** Inside a dialog that says already which step it is. */ bare?: boolean; d: IncidentFull; steps: Seen[]; next: Possible[]; pick: string; order: string[]; setPick: (k: string) => void };
/** The chosen step: drawn, then what it is, what it gave, what stops it and what the logs show. */
function Stage({ d, steps, next, pick, order, setPick, bare }: View) {
  const n = useNames(), seen = pick[0] === "s", [i, k] = pick.slice(1).split(".").map(Number), s = seen ? steps[i] : null, p = seen ? null : next[i], m: Move | undefined = s ?? (k === undefined ? p! : p?.then[k]), at = order.indexOf(pick.split(".")[0]);
  if (!m) return null;
  const [stage, , sense] = STAGE[m.stage] ?? STAGE[""], base = p && steps[p.from], after = order[at + 1], ahead = after && (after[0] === "s" ? steps[Number(after.slice(1))] : next[Number(after.slice(1))]);
  return (
    <article className="fade-in" aria-live="polite">
      <header className="flex items-start gap-4 px-5 pb-4 pt-5 sm:px-6">
        <div className="min-w-0 flex-1">
          {!bare && <><p className="text-sm text-ink-2">{seen ? `Step ${i + 1} of ${steps.length}` : "Possible, not seen here"}</p>
          <h3 className="mt-0.5 text-xl leading-tight">{m.name}</h3></>}
          <p className="mt-2 flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-sm text-ink-2">{s && hot(s) && <Severity value="critical" />}{p && k === undefined && <Tip text={STATE[p.state][2]}><span><Badge tone={STATE[p.state][1]}>{STATE[p.state][0]}</Badge></span></Tip>}<Tip text={sense}><span>{stage}</span></Tip><Technique a={{ mitre_id: m.mitre_id, technique: null }} bare /><span className="inline-flex items-center gap-1.5"><PlatformMark name={m.platform} className="size-4" />{n.platform(m.platform)}</span></p>
        </div>
        <span className="flex shrink-0 gap-1"><IconButton label="Step before" disabled={at <= 0} onClick={() => setPick(order[at - 1])}><ChevronLeft /></IconButton><IconButton label="Next step" disabled={!after} onClick={() => setPick(after)}><ChevronRight /></IconButton></span>
      </header>
      {s ? <Drawn s={s} d={d} /> : p && <Ahead p={p} i={i} on={k === undefined ? 0 : k + 1} onPick={setPick} />}
      <div className="space-y-6 px-5 py-5 sm:px-6">
        {base?.gain && k === undefined && <p>Possible since step {p!.from + 1}, <button type="button" onClick={() => setPick(`s${p!.from}`)} className="-my-2.5 inline-block py-2.5 font-medium hover:underline">{base.name}</button>.</p>}
        <div className="grid gap-x-8 gap-y-5 lg:grid-cols-2">
          {m.about && <div><Head icon={LightningIcon}>What this attack is</Head><p className="text-pretty">{m.about}</p></div>}
          {m.gain && <div><Head icon={KeyIcon}>{seen ? "What it gives the attacker" : "What it would give"}</Head><p className={cn("text-pretty font-medium", seen && "text-bad-ink")}>{m.gain}</p></div>}
        </div>
        {m.holds.length > 0 && <div><Head icon={ShieldCheckIcon}>What stops it</Head><ul className="divide-y rounded-lg border">{m.holds.map((h) => <li key={h.text} className="flex items-center gap-3 px-4 py-2.5"><span aria-hidden className={cn("grid size-5 shrink-0 place-items-center rounded-full", h.state === "done" ? "bg-good text-white dark:text-black" : "bg-sunken text-ink-3")}>{h.state === "done" ? <Check className="size-3" /> : h.state === "todo" ? <Clock className="size-3" /> : <Circle className="size-2.5" />}</span><span className="min-w-0 flex-1">{h.text}</span>{(d.state === "open" || h.state === "done") && <Badge tone={h.state === "done" ? "good" : h.state === "todo" ? "wait" : "neutral"}>{h.state === "done" ? "Done" : h.state === "todo" ? "To do" : "Not planned"}</Badge>}</li>)}</ul></div>}
        {s ? <div><Head icon={EyeIcon}>What your logs show</Head><ul className="divide-y rounded-lg border">{s.events.map((a) => <li key={a.id} className="px-4 py-3"><p className="flex items-start justify-between gap-3"><span className="font-medium">{a.rule_name}</span><Severity value={a.severity} /></p><p className="mt-0.5 text-sm text-ink-2"><span className="num">{a.first_at && time(a.first_at)}</span>{a.times > 1 && `, ${plural(a.times, "time")}`}{(a.entities?.from || a.entities?.to) && `, ${uniq([a.entities.from, a.entities.to]).join(" to ")}`}</p>{a.detail && <p className="mt-1.5 text-ink-2">{a.detail}</p>}{a.command && <Command label="command line">{a.command}</Command>}</li>)}</ul></div>
          : m.watch && <div><Head icon={EyeIcon}>Watch your logs for this</Head><p>{m.watch}</p></div>}
        {ahead && <button type="button" onClick={() => setPick(after)} className="item group flex w-full items-center gap-3 rounded-lg border px-4 py-3 text-left transition-colors hover:border-ink-3"><ArrowBendDownRightIcon aria-hidden className="size-5 shrink-0 text-ink-3" /><span className="min-w-0 flex-1"><span className="block text-sm text-ink-2">{after[0] === "s" ? "Then" : "May come next"}</span><span className="block truncate font-medium">{ahead.name}</span></span><ArrowRight aria-hidden className="size-4 text-ink-3 transition-transform group-hover:translate-x-0.5" /></button>}
      </div>
    </article>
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
          {x.todo ? <Badge tone="wait">In Mitigation</Badge> : <Tip text="Your threat detection did not propose this. Do it yourself or add it there."><span><Badge>Not planned yet</Badge></span></Tip>}
        </li>))}</ul>
    </footer>
  );
}
