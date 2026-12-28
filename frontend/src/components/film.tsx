"use client";
import { CheckIcon, PauseIcon, PlayIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { PlatformMark } from "./brand";

/** One round of the film in milliseconds. */
const ROUND = 15600;
/** The lit lines of the circuit board in parts of 100 of the picture, written by `docs/art/lock.py`. */
const LINES = ["M72.2 38.4L83 30.9L81.7 14.6L91.7 7.9L123.5 7.9L134.2 0.5L154.9 0.5", "M68.3 35.9L80.9 27.3L79.5 9L91 1.6L118.8 1.6L126.4 -3.6", "M62.5 32.1L75.1 23.7L74.1 7.9L85.7 0.5L110 0.5", "M76.2 72.7L87.1 80.3L89 102.9L96.2 108.1L103.5 113.4L105.1 128", "M5.6 4.7L12.2 9L11.5 15.7L14.9 17.9L40.3 17.9L49.3 23.7L56.7 23.7", "M18.6 66.8L5.5 75.7L3.9 91.3L-15.2 104.6L-16.2 111.6", "M78.1 71.2L93.6 81.8L94.2 88.1L95.5 101.2L112.5 113.4", "M54.9 27.3L62.2 22.6L69.5 22.6L68.7 6.9L70.4 5.8L69.6 -8.6L77.7 -13.5", "M36.1 34.6L27 28.5L-6.6 28.5L-14.9 22.6L-14.5 20.2", "M38.6 81.8L20.9 94.6L19.4 118.8L12.1 124.3", "M34.1 35.9L26.8 30.9L8.1 30.9L6.3 29.7L-8.6 29.7L-16.9 23.7", "M24.5 71.2L15.8 77.2L14.6 93L2.9 101.2L1.5 115.2", "M55.6 88.1L68.9 97.9L73.3 97.9L77.8 101.2L78.5 111.6L79.3 126.1", "M30.2 38.4L21.1 32.1L-9 32.1L-14 28.5"];
const REACH = [["aws", "release-admin", "Full admin access"], ["postgres", "orders-db", "Read and write"], ["vault", "payment-keys", "Read"]] as const;
const WAYS = ["M7.4 15.4H9.4C12 15.4 10.6 7.9 13.2 7.9H13.6", "M7.4 15.4H13.6", "M7.4 15.4H9.4C12 15.4 10.6 22.9 13.2 22.9H13.6"];
const STEPS = ["Detach the admin policy", "Keep the access in use"];

type Key = [at: number, look: Keyframe];
const gone = { opacity: 0, transform: "translateY(0.8em)" }, here = { opacity: 1, transform: "none" };
/** Comes at one time, goes at another. */
const stay = (from: number, to: number, start: Keyframe = gone, end: Keyframe = { opacity: 0, transform: "none" }): Key[] => [[0, start], [from, start], [from + 420, here], [to, here], [to + 320, end]];
const draw = (from: number): Key[] => [[0, { strokeDashoffset: 1.02 }], [from, { strokeDashoffset: 1.02 }], [from + 650, { strokeDashoffset: 0 }]];
const seen = (from: number, to = ROUND): Key[] => [[0, { opacity: 0 }], [from, { opacity: 0 }], [from + 260, { opacity: 1 }], [to, { opacity: 1 }]];
/** The whole picture, and the small tile that stays of it: the sign on the case, which is the identity. */
const whole = { opacity: 1, transform: "none", clipPath: "inset(0% 0% 0% 0% round 0em)" }, tile = { opacity: 1, transform: "translate(-12.36em,1.15em) scale(0.5)", clipPath: "inset(35% 26.5% 35% 43.5% round 2.6em)" };
const shut = { transform: "none" }, open = { transform: "translate(-6.54%,-4.42%)" };
/** Who does what, and when: the lock closes and lights up, its sign becomes the identity, the identity shows what it reaches, the finding is fixed. */
const SCRIPT: Record<string, Key[]> = {
  picture: [[0, whole], [3900, whole], [4620, tile], [4800, tile], [4900, { ...tile, opacity: 0 }], [9320, { ...tile, opacity: 0 }], [9340, { ...whole, opacity: 0 }], [15200, { ...whole, opacity: 0 }], [ROUND, whole]],
  bar: [[0, shut], [350, shut], [900, open], [1350, open], [1580, { transform: "translate(0.5%,0.34%)" }], [1720, shut]],
  lit: [[0, { opacity: 1 }], [100, { opacity: 1 }], [500, { opacity: 0 }], [1580, { opacity: 0 }], [2000, { opacity: 1 }]],
  glow: [[0, { opacity: 1 }], [100, { opacity: 1 }], [500, { opacity: 0 }], [1580, { opacity: 0 }], [2000, { opacity: 1 }], [3900, { opacity: 1 }], [4620, { opacity: 0 }], [15100, { opacity: 0 }], [ROUND, { opacity: 1 }]],
  field: [[0, { opacity: 0.36 }], [3900, { opacity: 0.36 }], [4620, { opacity: 0.16 }], [15100, { opacity: 0.16 }], [ROUND, { opacity: 0.36 }]],
  who: stay(4350, 9000, { opacity: 0, transform: "none" }), name: stay(4900, 9000), reach: stay(4900, 9000),
  way0: draw(5200), way1: draw(5320), way2: draw(5440), ways: [[0, { opacity: 1 }], [9000, { opacity: 1 }], [9300, { opacity: 0 }]],
  to0: stay(5650, 9000), to1: stay(5770, 9000), to2: stay(5890, 9000),
  bad: draw(7050), alarm: seen(7600),
  finding: stay(9250, 15050, { opacity: 0, transform: "translate(5.3em,-7em) scale(0.5)" }),
  step0: stay(9600, ROUND), step1: stay(9730, ROUND), act: stay(9860, ROUND),
  press: [[0, here], [11700, here], [11830, { transform: "scale(0.955)" }], [12000, here]],
  tick0: stay(12100, ROUND, { opacity: 0, transform: "scale(0.4)" }), tick1: stay(12450, ROUND, { opacity: 0, transform: "scale(0.4)" }),
  done: seen(12850), solved: seen(12850), open: [[0, { opacity: 1 }], [12850, { opacity: 1 }], [13110, { opacity: 0 }]],
};
/** A signal runs along each lit line once the lock is shut. */
LINES.forEach((_, i) => { const from = 1900 + (i * 370) % 900; SCRIPT[`signal${i}`] = [[0, { strokeDashoffset: 0.16 }], [from, { strokeDashoffset: 0.16 }], [from + 1300, { strokeDashoffset: -1.02 }]]; });
const frames = (name: string, keys: Key[]): Keyframe[] => { const all = keys.map(([at, look]) => ({ ...look, offset: Math.min(1, at / ROUND), easing: name.startsWith("signal") ? "linear" : "cubic-bezier(0.3,0.7,0.2,1)" })), end = all[all.length - 1]; return end.offset < 1 ? [...all, { ...end, offset: 1 }] : all; };

const layer = (name: string) => ({ backgroundImage: `url(/brand/lock/${name}.webp)`, backgroundSize: "100% 100%" });
const Logo = ({ name, className }: { name: string; className?: string }) => <span className={cn("grid size-[3em] shrink-0 place-items-center rounded-[0.8em] bg-white text-[#232f3e]", className)}><PlatformMark name={name} className="size-[68%]" /></span>;

/** A small film of what the product does, only on screens that have room for it. The names in it are made up, not live data. Who asked for less motion sees the closed lock until they press play. */
export function Film({ className }: { className?: string }) {
  const stage = useRef<HTMLDivElement>(null), reel = useRef<Animation[]>([]), [playing, setPlaying] = useState(false);
  useEffect(() => {
    const box = stage.current!, room = matchMedia("(min-width: 64rem), (min-width: 48rem) and (min-height: 60rem)"), calm = matchMedia("(prefers-reduced-motion: reduce)").matches; let left = false;
    const stop = () => { reel.current.forEach((a) => a.cancel()); reel.current = []; };
    const start = async () => {
      stop(); if (!room.matches) return;
      await Promise.all(["board", "glow", "bar", "case", "lit"].map((n) => { const i = new Image(); i.src = `/brand/lock/${n}.webp`; return i.decode().catch(() => {}); }));
      if (left || !room.matches || reel.current.length) return;
      reel.current = Object.entries(SCRIPT).map(([name, keys]) => box.querySelector(`[data-part="${name}"]`)!.animate(frames(name, keys), { duration: ROUND, iterations: Infinity }));
      if (calm) reel.current.forEach((a) => { a.pause(); a.currentTime = 3800; });
      setPlaying(!calm);
    };
    void start(); room.addEventListener("change", start);
    return () => { left = true; room.removeEventListener("change", start); stop(); };
  }, []);
  const turn = () => { reel.current.forEach((a) => (playing ? a.pause() : a.play())); setPlaying(!playing); };
  return (
    <>
    <div className={cn("@container-size relative", className)}>
      <div ref={stage} aria-hidden className="absolute left-1/2 top-1/2 h-[28.5em] w-[28em] -translate-1/2 leading-tight text-white" style={{ fontSize: "min(calc(100cqw / 28), calc(100cqh / 28.5))" }}>
        {/* the board runs on under the whole card; the lock stands on it at the same place in both pictures */}
        <div data-part="field" className="absolute -left-[29.2em] -top-[12.75em] h-[54em] w-[86.4em] opacity-[0.36]" style={layer("board")}>
          {[-1, 1].map((n) => <div key={n} className="absolute inset-y-0 w-full -scale-x-100" style={{ ...layer("board"), left: `${n * 99.95}%` }} />)}
          <div data-part="glow" className="absolute inset-0" style={layer("glow")} />
          <svg viewBox="0 0 100 100" fill="none" className="absolute left-[25.2em] top-[9em] size-[36em] overflow-visible">{LINES.map((d, i) => <path key={d} data-part={`signal${i}`} d={d} pathLength={1} strokeDasharray="0.11 3" strokeDashoffset={0.16} stroke="#e2f8ff" strokeWidth={0.6} />)}</svg>
        </div>
        <div data-part="picture" className="absolute -left-[4em] -top-[3.75em] size-[36em] origin-[58.5%_50%]">
          <div data-part="bar" className="absolute inset-0" style={layer("bar")} /><div className="absolute inset-0" style={layer("case")} /><div data-part="lit" className="absolute inset-0" style={layer("lit")} />
        </div>

        <div data-part="reach" className="absolute left-[2em] top-[1.6em] opacity-0"><span className="text-[1.15em] font-medium text-white/80">What it can reach</span></div>
        <svg data-part="ways" viewBox="0 0 28 28.5" fill="none" className="absolute inset-0 size-full">
          {WAYS.map((d, i) => <path key={d} data-part={`way${i}`} d={d} pathLength={1} strokeDasharray="1 2" strokeDashoffset={1.02} stroke="#00aeef" strokeWidth={0.15} />)}
          <path data-part="bad" d={WAYS[0]} pathLength={1} strokeDasharray="1 2" strokeDashoffset={1.02} stroke="#ff7a4d" strokeWidth={0.22} />
        </svg>
        <div data-part="who" className="absolute left-[2em] top-[12.7em] opacity-0"><Logo name="kubernetes" className="size-[5.4em] rounded-[1.3em]" /></div>
        <div data-part="name" className="absolute left-[2em] top-[18.9em] opacity-0"><span className="block text-[1.1em] font-semibold">payments-api</span><span className="mt-[0.2em] block text-[1em] text-white/75">Service account</span></div>
        {REACH.map(([p, n, k], i) => (
          <div key={p} data-part={`to${i}`} className="absolute left-[13em] flex h-[5em] w-[13.4em] items-center gap-[0.8em] rounded-[1.1em] border border-white/15 bg-[#0b2b45] px-[0.8em] opacity-0" style={{ top: `${5.4 + i * 7.5}em` }}>
            <Logo name={p} className="size-[2.9em]" /><span className="min-w-0"><span className="block text-[1.1em] font-semibold">{n}</span><span className="mt-[0.15em] block whitespace-nowrap text-[0.98em] text-white/75">{k}</span></span>
            {!i && <span data-part="alarm" className="absolute -inset-px rounded-[inherit] border-[0.18em] border-[#ff7a4d] opacity-0" />}
          </div>
        ))}

        <div data-part="finding" className="absolute inset-x-[1.6em] top-[1.5em] rounded-[1.4em] border border-white/15 bg-[#0b2b45] p-[1.45em] opacity-0">
          <div className="flex items-center justify-between"><span className="text-[1.05em] text-white/75">Posture finding</span>
            <span className="grid text-[1em] font-semibold *:col-start-1 *:row-start-1 *:rounded-[0.5em] *:px-[0.7em] *:py-[0.25em] *:text-center"><span data-part="open" className="bg-[#552a20] text-[#ffb299]">Critical</span><span data-part="solved" className="bg-[#164d37] text-[#97ecbd] opacity-0">Resolved</span></span></div>
          <div className="mt-[1.1em] flex items-center gap-[1em]"><Logo name="aws" className="size-[3.9em] rounded-[1em]" />
            <span><span className="block text-[1.32em] font-semibold">Unused admin access</span><span className="mt-[0.2em] block text-[1.05em] text-white/75">release-admin</span></span></div>
          <div className="mt-[1.4em] border-t border-white/15 pt-[1.2em] text-[1.05em] text-white/75">Remediation</div>
          {STEPS.map((t, i) => <div key={t} data-part={`step${i}`} className="mt-[0.9em] flex items-center gap-[0.8em] opacity-0"><span className="relative size-[1.7em] rounded-full border-[0.13em] border-white/40"><span data-part={`tick${i}`} className="absolute -inset-[0.13em] grid place-items-center rounded-full bg-[#1f8a55] opacity-0"><CheckIcon weight="bold" className="size-[1.05em]" /></span></span><span className="text-[1.15em]">{t}</span></div>)}
          <div data-part="act" className="mt-[1.5em] opacity-0"><div data-part="press" className="relative grid h-[3.5em] place-items-center overflow-hidden rounded-[0.9em] bg-[#0077c2]"><span className="text-[1.15em] font-semibold">Approve and fix</span>
            <span data-part="done" className="absolute inset-0 flex items-center justify-center gap-[0.5em] bg-[#1f8a55] opacity-0"><CheckIcon weight="bold" className="size-[1.3em]" /><span className="text-[1.15em] font-semibold">Fixed</span></span></div></div>
        </div>
      </div>
    </div>
    <button type="button" onClick={turn} aria-label={playing ? "Pause the animation" : "Play the animation"} className="absolute right-9 top-10 z-10 hidden max-xl:right-6 size-9 film:grid place-items-center rounded-full bg-[#03182a] text-white/80 ring-1 ring-white/15 transition-colors hover:bg-[#0b2b45] hover:text-white focus-visible:outline-white">{playing ? <PauseIcon weight="fill" className="size-3.5" /> : <PlayIcon weight="fill" className="size-3.5" />}</button>
    </>
  );
}
