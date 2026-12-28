"use client";
import { CheckIcon } from "@phosphor-icons/react";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/cn";
import { PlatformMark } from "./brand";

/** One round of the film in milliseconds, and when its three scenes begin. */
const ROUND = 15600, REACHES = 4500, FIXES = 9700;
/** The lit lines of the circuit board in parts of 100 of the picture, written by `docs/art/lock.py`. */
const LINES = ["M72.2 38.4L83 30.9L81.7 14.6L91.7 7.9L123.5 7.9L134.2 0.5L154.9 0.5", "M68.3 35.9L80.9 27.3L79.5 9L91 1.6L118.8 1.6L126.4 -3.6", "M62.5 32.1L75.1 23.7L74.1 7.9L85.7 0.5L110 0.5", "M76.2 72.7L87.1 80.3L89 102.9L96.2 108.1L103.5 113.4L105.1 128", "M5.6 4.7L12.2 9L11.5 15.7L14.9 17.9L40.3 17.9L49.3 23.7L56.7 23.7", "M18.6 66.8L5.5 75.7L3.9 91.3L-15.2 104.6L-16.2 111.6", "M78.1 71.2L93.6 81.8L94.2 88.1L95.5 101.2L112.5 113.4", "M54.9 27.3L62.2 22.6L69.5 22.6L68.7 6.9L70.4 5.8L69.6 -8.6L77.7 -13.5", "M36.1 34.6L27 28.5L-6.6 28.5L-14.9 22.6L-14.5 20.2", "M38.6 81.8L20.9 94.6L19.4 118.8L12.1 124.3", "M34.1 35.9L26.8 30.9L8.1 30.9L6.3 29.7L-8.6 29.7L-16.9 23.7", "M24.5 71.2L15.8 77.2L14.6 93L2.9 101.2L1.5 115.2", "M55.6 88.1L68.9 97.9L73.3 97.9L77.8 101.2L78.5 111.6L79.3 126.1", "M30.2 38.4L21.1 32.1L-9 32.1L-14 28.5"];
const REACH = [["aws", "release-admin", "Full admin"], ["postgres", "orders-db", "Read, write"], ["vault", "payment-keys", "Read"]] as const;
const WAYS = ["M14 13H15.4C18 13 16.6 5.4 19.2 5.4H20", "M14 13H20", "M14 13H15.4C18 13 16.6 20.6 19.2 20.6H20"];
const FACTS = [["Owner", "Payments"], ["Environment", "Production"], ["Last used", "Just now"]] as const;
const STEPS = ["Detach the administrator policy", "Grant only the access in use"];
const SCENES = [["Protect every identity", 0, REACHES], ["See what it can reach", REACHES, FIXES], ["Fix what is at risk", FIXES, ROUND]] as const;

type Key = [at: number, look: Keyframe];
const gone = { opacity: 0, transform: "translateY(0.9em)" }, here = { opacity: 1, transform: "none" };
/** Comes at one time, goes at another. */
const stay = (from: number, to: number, start: Keyframe = gone, end: Keyframe = { opacity: 0, transform: "none" }): Key[] => [[0, start], [from, start], [from + 560, here], [to, here], [to + 340, end]];
const draw = (from: number): Key[] => [[0, { strokeDashoffset: 1.02 }], [from, { strokeDashoffset: 1.02 }], [from + 700, { strokeDashoffset: 0 }]];
const seen = (from: number, to = ROUND): Key[] => [[0, { opacity: 0 }], [from, { opacity: 0 }], [from + 280, { opacity: 1 }], [to, { opacity: 1 }]];
const shut = { transform: "none" }, open = { transform: "translate(-6.54%,-4.42%)" };
const away = REACHES + 4900, back = ROUND - 350;
/** Who does what, and when: the lock closes and lights up, an identity shows what it reaches, the finding is fixed. */
const SCRIPT: Record<string, Key[]> = {
  picture: [[0, here], [REACHES - 250, here], [REACHES + 350, { opacity: 0, transform: "scale(0.94)" }], [back - 150, { opacity: 0, transform: "scale(0.94)" }], [ROUND, here]],
  bar: [[0, shut], [350, shut], [900, open], [1350, open], [1580, { transform: "translate(0.5%,0.34%)" }], [1720, shut]],
  lit: [[0, { opacity: 1 }], [100, { opacity: 1 }], [500, { opacity: 0 }], [1580, { opacity: 0 }], [2000, { opacity: 1 }]],
  glow: [[0, { opacity: 1 }], [100, { opacity: 1 }], [500, { opacity: 0 }], [1580, { opacity: 0 }], [2000, { opacity: 1 }], [REACHES - 250, { opacity: 1 }], [REACHES + 350, { opacity: 0 }], [back, { opacity: 0 }], [ROUND, { opacity: 1 }]],
  field: [[0, { opacity: 0.62 }], [REACHES - 250, { opacity: 0.62 }], [REACHES + 450, { opacity: 0.13 }], [back - 150, { opacity: 0.13 }], [ROUND, { opacity: 0.62 }]],
  who: stay(REACHES + 200, away), way0: draw(REACHES + 1000), way1: draw(REACHES + 1100), way2: draw(REACHES + 1200), ways: [[0, { opacity: 1 }], [away, { opacity: 1 }], [away + 300, { opacity: 0 }]],
  to0: stay(REACHES + 1350, away), to1: stay(REACHES + 1470, away), to2: stay(REACHES + 1590, away),
  bad: draw(REACHES + 2700), alarm: seen(REACHES + 3250), calm: [[0, { opacity: 1 }], [REACHES + 3250, { opacity: 1 }], [REACHES + 3500, { opacity: 0 }]],
  finding: stay(FIXES, back - 350), step0: stay(FIXES + 450, ROUND), step1: stay(FIXES + 570, ROUND), act: stay(FIXES + 700, ROUND),
  press: [[0, here], [FIXES + 2200, here], [FIXES + 2330, { transform: "scale(0.965)" }], [FIXES + 2500, here]],
  tick0: stay(FIXES + 2600, ROUND, { opacity: 0, transform: "scale(0.4)" }), tick1: stay(FIXES + 2950, ROUND, { opacity: 0, transform: "scale(0.4)" }),
  done: seen(FIXES + 3350), solved: seen(FIXES + 3350), open: [[0, { opacity: 1 }], [FIXES + 3350, { opacity: 1 }], [FIXES + 3620, { opacity: 0 }]],
};
/** A signal runs along each lit line once the lock is shut. */
LINES.forEach((_, i) => { const from = 1900 + (i * 370) % 900; SCRIPT[`signal${i}`] = [[0, { strokeDashoffset: 0.16 }], [from, { strokeDashoffset: 0.16 }], [from + 1300, { strokeDashoffset: -1.02 }]]; });
/** Under the picture a line fills while its scene plays. */
SCENES.forEach(([, from, to], i) => {
  SCRIPT[`line${i}`] = [[0, { transform: "scaleX(0)" }], [from, { transform: "scaleX(0)" }], [to, { transform: "scaleX(1)" }]];
  SCRIPT[`word${i}`] = [[0, { opacity: i ? 0.62 : 1 }], [from, { opacity: i ? 0.62 : 1 }], [from + (i ? 300 : 0), { opacity: 1 }], [to - 150, { opacity: 1 }], [Math.min(ROUND, to + 150), { opacity: to === ROUND ? 1 : 0.62 }]];
});
const frames = (name: string, keys: Key[]): Keyframe[] => { const all = keys.map(([at, look]) => ({ ...look, offset: Math.min(1, at / ROUND), easing: /^(signal|line)/.test(name) ? "linear" : "cubic-bezier(0.22,0.8,0.2,1)" })), end = all[all.length - 1]; return end.offset < 1 ? [...all, { ...end, offset: 1 }] : all; };

const layer = (name: string) => ({ backgroundImage: `url(/brand/lock/${name}.webp)`, backgroundSize: "100% 100%" });
const Logo = ({ name, className }: { name: string; className?: string }) => <span className={cn("grid shrink-0 place-items-center rounded-[0.7em] border border-line bg-white text-[#232f3e]", className)}><PlatformMark name={name} className="size-[66%]" /></span>;
const card = "rounded-[1em] bg-surface text-ink shadow-[0_1.4em_3em_-1em_rgb(0_10_22/0.55)] ring-1 ring-black/5 dark:ring-white/10";

/** A small film of what the product does, only on screens that have room for it. The names in it are made up, not live data. It plays three rounds and then rests on the closed lock, where it also stays for who asked for less motion. */
export function Film({ className }: { className?: string }) {
  const stage = useRef<HTMLDivElement>(null), reel = useRef<Animation[]>([]);
  useEffect(() => {
    const box = stage.current!, room = matchMedia("(min-width: 64rem), (min-width: 48rem) and (min-height: 60rem)"), calm = matchMedia("(prefers-reduced-motion: reduce)").matches; let left = false;
    const stop = () => { reel.current.forEach((a) => a.cancel()); reel.current = []; };
    const start = async () => {
      stop(); if (!room.matches || calm) return;
      await Promise.all(["board", "glow", "bar", "case", "lit"].map((n) => { const i = new Image(); i.src = `/brand/lock/${n}.webp`; return i.decode().catch(() => {}); }));
      if (left || !room.matches || reel.current.length) return;
      reel.current = Object.entries(SCRIPT).map(([name, keys]) => box.querySelector(`[data-part="${name}"]`)!.animate(frames(name, keys), { duration: ROUND, iterations: 3 }));
    };
    void start(); room.addEventListener("change", start);
    return () => { left = true; room.removeEventListener("change", start); stop(); };
  }, []);
  return (
    <div ref={stage} aria-hidden className={cn("flex flex-col", className)}>
      <div className="@container-size relative min-h-0 flex-1">
        <div className="absolute left-1/2 top-1/2 h-[26em] w-[34em] -translate-1/2 leading-tight text-white" style={{ fontSize: "min(calc(100cqw / 34), calc(100cqh / 26))" }}>
          {/* the board is seen around the lock only, so that nothing runs behind the text */}
          <div data-part="field" className="absolute -left-[26.2em] -top-[14em] h-[54em] w-[86.4em] opacity-[0.62] [mask-image:radial-gradient(ellipse_30%_35%_at_50%_50%,#000_35%,transparent_100%)]" style={layer("board")}>
            <div data-part="glow" className="absolute inset-0" style={layer("glow")} />
            <svg viewBox="0 0 100 100" fill="none" className="absolute left-[25.2em] top-[9em] size-[36em] overflow-visible">{LINES.map((d, i) => <path key={d} data-part={`signal${i}`} d={d} pathLength={1} strokeDasharray="0.11 3" strokeDashoffset={0.16} stroke="#e2f8ff" strokeWidth={0.6} />)}</svg>
          </div>
          <div data-part="picture" className="absolute -left-[1em] -top-[5em] size-[36em]">
            <div data-part="bar" className="absolute inset-0" style={layer("bar")} /><div className="absolute inset-0" style={layer("case")} /><div data-part="lit" className="absolute inset-0" style={layer("lit")} />
          </div>

          <svg data-part="ways" viewBox="0 0 34 26" fill="none" className="absolute inset-0 size-full">
            {WAYS.map((d, i) => <path key={d} data-part={`way${i}`} d={d} pathLength={1} strokeDasharray="1 2" strokeDashoffset={1.02} stroke="#5fb8e6" strokeWidth={0.09} />)}
            <path data-part="bad" d={WAYS[0]} pathLength={1} strokeDasharray="1 2" strokeDashoffset={1.02} stroke="#ff7a4d" strokeWidth={0.14} />
          </svg>
          <div data-part="who" className={cn(card, "absolute left-0 top-[5.9em] w-[14em] opacity-0")}>
            <div className="flex items-center gap-[0.8em] px-[1em] py-[1em]"><Logo name="kubernetes" className="size-[2.7em]" /><span><span className="block text-[0.95em] font-semibold">payments-api</span><span className="mt-[0.2em] block text-[0.8em] text-ink-2">Service account</span></span></div>
            <div className="border-t border-line px-[1em] py-[0.9em]">{FACTS.map(([k, v]) => <div key={k} className="flex justify-between py-[0.42em] text-[0.8em]"><span className="text-ink-2">{k}</span><span className="font-medium">{v}</span></div>)}</div>
          </div>
          {REACH.map(([p, n, k], i) => (
            <div key={p} data-part={`to${i}`} className={cn(card, "absolute left-[20em] flex h-[4.4em] w-[14em] items-center gap-[0.8em] px-[0.9em] opacity-0")} style={{ top: `${3.2 + i * 7.6}em` }}>
              <Logo name={p} className="size-[2.5em]" /><span className="min-w-0 flex-1"><span className="block truncate text-[0.92em] font-semibold">{n}</span>
                <span className="mt-[0.3em] grid w-fit text-[0.76em] *:col-start-1 *:row-start-1"><span data-part={i ? undefined : "calm"} className="text-ink-2">{k}</span>{!i && <span data-part="alarm" className="-my-[0.1em] whitespace-nowrap font-semibold text-bad-ink opacity-0">{k}, not needed</span>}</span></span>
            </div>
          ))}

          <div data-part="finding" className={cn(card, "absolute left-[3em] top-[1.6em] w-[28em] opacity-0")}>
            <div className="flex items-center gap-[0.9em] px-[1.3em] pb-[1em] pt-[1.2em]"><Logo name="aws" className="size-[2.9em]" />
              <span className="min-w-0 flex-1"><span className="block text-[1.05em] font-semibold tracking-[-0.01em]">release-admin has more rights than it uses</span><span className="mt-[0.25em] block text-[0.8em] text-ink-2">Used by payments-api, Production</span></span>
              <span className="grid self-start text-[0.76em] font-semibold *:col-start-1 *:row-start-1 *:rounded-[0.45em] *:px-[0.65em] *:py-[0.3em] *:text-center"><span data-part="open" className="bg-bad-soft text-bad-ink">Critical</span><span data-part="solved" className="bg-good-soft text-good-ink opacity-0">Fixed</span></span></div>
            <div className="border-t border-line px-[1.3em] py-[1em]"><p className="text-[0.8em] text-ink-2">What is wrong</p><p className="mt-[0.5em] text-[0.88em]"><span className="rounded-[0.35em] bg-bad-soft px-[0.45em] py-[0.12em] font-medium text-bad-ink">AdministratorAccess</span> on every resource</p></div>
            <div className="border-t border-line px-[1.3em] py-[1em]"><p className="text-[0.8em] text-ink-2">How to fix it</p>
              {STEPS.map((t, i) => <div key={t} data-part={`step${i}`} className="mt-[0.7em] flex items-center gap-[0.7em] opacity-0"><span className="relative grid size-[1.5em] place-items-center rounded-full bg-sunken"><span className="text-[0.76em] font-medium text-ink-2">{i + 1}</span><span data-part={`tick${i}`} className="absolute inset-0 grid place-items-center rounded-full bg-[#17804a] text-white opacity-0"><CheckIcon weight="bold" className="size-[0.85em]" /></span></span><span className="text-[0.88em]">{t}</span></div>)}</div>
            <div data-part="act" className="flex items-center justify-between border-t border-line px-[1.3em] py-[0.95em] opacity-0"><span className="text-[0.8em] text-ink-2">Needs one approval</span>
              <div data-part="press" className="relative grid h-[2.5em] w-[9em] place-items-center overflow-hidden rounded-[0.65em] bg-brand text-white"><span className="text-[0.86em] font-medium">Approve the fix</span>
                <span data-part="done" className="absolute inset-0 flex items-center justify-center gap-[0.4em] bg-[#17804a] opacity-0"><CheckIcon weight="bold" className="size-[1em]" /><span className="text-[0.86em] font-medium">Approved</span></span></div></div>
          </div>
        </div>
      </div>
      <ul className="mt-6 grid shrink-0 grid-cols-3 gap-4 text-[clamp(0.8125rem,1vw,0.9375rem)]">{SCENES.map(([t], i) => <li key={t}><span className="block h-0.5 overflow-hidden rounded-full bg-white/20"><span data-part={`line${i}`} className="block h-full origin-left rounded-full bg-[#00aeef]" style={{ transform: "scaleX(0)" }} /></span><span data-part={`word${i}`} className="mt-2.5 block font-medium" style={{ opacity: i ? 0.62 : 1 }}>{t}</span></li>)}</ul>
    </div>
  );
}
