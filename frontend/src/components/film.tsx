"use client";
import { CheckIcon, PauseIcon, PlayIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { PlatformMark } from "./brand";

/** One round of the film in milliseconds, and when each of its three scenes begins. */
const ROUND = 14600, SCENES = [0, 3500, 8500, ROUND];
const REACH = [["aws", "release-admin", "Full admin access"], ["postgres", "orders-db", "Read and write"], ["vault", "payment-keys", "Read"]] as const;
const WAYS = ["M7.4 15.4H9.4C12 15.4 10.6 7.9 13.2 7.9H13.6", "M7.4 15.4H13.6", "M7.4 15.4H9.4C12 15.4 10.6 22.9 13.2 22.9H13.6"];
const STEPS = ["Detach the admin policy", "Keep the access in use"];

type Key = [at: number, look: Keyframe];
const gone = { opacity: 0, transform: "translateY(0.8em)" }, here = { opacity: 1, transform: "none" };
/** Comes at one time, goes at another. */
const stay = (from: number, to: number, start: Keyframe = gone, end: Keyframe = { opacity: 0, transform: "none" }): Key[] => [[0, start], [from, start], [from + 420, here], [to, here], [to + 320, end]];
const draw = (from: number): Key[] => [[0, { strokeDashoffset: 1.02 }], [from, { strokeDashoffset: 1.02 }], [from + 650, { strokeDashoffset: 0 }]];
const big = { opacity: 1, transform: "translateY(-1.9em) scale(0.86)" }, small = { opacity: 1, transform: "translate(-9.3em,-3.5em) scale(0.474)" };
/** Who does what, and when: the lock closes, its case becomes the identity, the identity shows what it reaches, the finding is fixed. */
const SCRIPT: Record<string, Key[]> = {
  lock: [[0, big], [3600, big], [4250, small], [8300, small], [8620, { ...small, opacity: 0 }], [8640, { ...big, opacity: 0 }], [14250, { ...big, opacity: 0 }], [14600, big]],
  bow: [[0, here], [450, here], [850, { transform: "translateY(-2.8em)" }], [1350, { transform: "translateY(-2.8em)" }], [1560, { transform: "translateY(0.25em)" }], [1720, here], [3150, here], [3600, { transform: "translateY(7.5em)" }], [8640, { transform: "translateY(7.5em)" }], [8660, here]],
  person: [[0, { color: "#0068ac", opacity: 1 }], [450, { color: "#0068ac", opacity: 1 }], [850, { color: "#a9bfce", opacity: 1 }], [1500, { color: "#a9bfce", opacity: 1 }], [1750, { color: "#0068ac", opacity: 1 }], [3500, { color: "#0068ac", opacity: 1 }], [3850, { color: "#0068ac", opacity: 0 }], [8640, { color: "#0068ac", opacity: 0 }], [8660, { color: "#0068ac", opacity: 1 }]],
  mark: [[0, { opacity: 0 }], [3560, { opacity: 0 }], [3900, { opacity: 1 }], [8640, { opacity: 1 }], [8660, { opacity: 0 }]],
  echo: [[0, { opacity: 0, transform: "none" }], [1540, { opacity: 0, transform: "none" }], [1580, { opacity: 0.9, transform: "none" }], [2500, { opacity: 0, transform: "scale(1.42)" }]],
  halo: [[0, { opacity: 1 }], [3200, { opacity: 1 }], [3600, { opacity: 0 }], [14250, { opacity: 0 }], [14600, { opacity: 1 }]],
  name: stay(4250, 8300), reach: stay(4250, 8300),
  way0: draw(4450), way1: draw(4570), way2: draw(4690), ways: [[0, { opacity: 1 }], [8300, { opacity: 1 }], [8620, { opacity: 0 }]],
  to0: stay(4900, 8300), to1: stay(5020, 8300), to2: stay(5140, 8300),
  bad: draw(6350), alarm: [[0, { opacity: 0 }], [6900, { opacity: 0 }], [7150, { opacity: 1 }]],
  finding: stay(8500, 14050, { opacity: 0, transform: "translate(5.3em,-7em) scale(0.5)" }),
  step0: stay(8850, 14600), step1: stay(8980, 14600), act: stay(9110, 14600),
  press: [[0, here], [10750, here], [10880, { transform: "scale(0.955)" }], [11050, here]],
  tick0: stay(11150, 14600, { opacity: 0, transform: "scale(0.4)" }), tick1: stay(11500, 14600, { opacity: 0, transform: "scale(0.4)" }),
  done: [[0, { opacity: 0 }], [11900, { opacity: 0 }], [12150, { opacity: 1 }]], open: [[0, { opacity: 1 }], [11900, { opacity: 1 }], [12150, { opacity: 0 }]],
  solved: [[0, { opacity: 0 }], [11900, { opacity: 0 }], [12150, { opacity: 1 }]],
};
/** The three marks under the film: each fills while its scene plays. */
SCENES.slice(0, 3).forEach((from, i) => { SCRIPT[`scene${i}`] = [[0, { transform: "scaleX(0)" }], [from, { transform: "scaleX(0)" }], [SCENES[i + 1], { transform: "none" }]]; });
const frames = (name: string, keys: Key[]): Keyframe[] => { const all = keys.map(([at, look]) => ({ ...look, offset: Math.min(1, at / ROUND), easing: name.startsWith("scene") ? "linear" : "cubic-bezier(0.3,0.7,0.2,1)" })), end = all[all.length - 1]; return end.offset < 1 ? [...all, { ...end, offset: 1 }] : all; };

/** A small film of what the product does. A drawing with made-up names, not live data. Who asked for less motion sees the closed lock until they press play. */
export function Film({ className }: { className?: string }) {
  const stage = useRef<HTMLDivElement>(null), reel = useRef<Animation[]>([]), [playing, setPlaying] = useState(false);
  useEffect(() => {
    const box = stage.current!, calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const all = Object.entries(SCRIPT).map(([name, keys]) => box.querySelector(`[data-part="${name}"]`)!.animate(frames(name, keys), { duration: ROUND, iterations: Infinity }));
    reel.current = all;
    if (calm) all.forEach((a) => { a.pause(); a.currentTime = 2800; });
    setPlaying(!calm); // eslint-disable-line react-hooks/set-state-in-effect -- only the browser knows whether less motion is wanted
    return () => all.forEach((a) => a.cancel());
  }, []);
  const turn = () => { reel.current.forEach((a) => (playing ? a.pause() : a.play())); setPlaying(!playing); };
  return (
    <div className={cn("group/film @container-size relative overflow-hidden bg-[#052a47]", className)}>
      <div ref={stage} aria-hidden className="absolute left-1/2 top-1/2 h-[30em] w-[28em] -translate-1/2 leading-tight text-white" style={{ fontSize: "min(calc(100cqw / 28), calc(100cqh / 30))" }}>
        <div data-part="reach" className="absolute left-[2em] top-[1.6em] opacity-0"><span className="text-[1.15em] font-medium text-white/80">What it can reach</span></div>
        <svg data-part="ways" viewBox="0 0 28 30" fill="none" className="absolute inset-0 size-full">
          {WAYS.map((d, i) => <path key={d} data-part={`way${i}`} d={d} pathLength={1} strokeDasharray="1 2" strokeDashoffset={1.02} stroke="#00aeef" strokeWidth={0.16} />)}
          <path data-part="bad" d={WAYS[0]} pathLength={1} strokeDasharray="1 2" strokeDashoffset={1.02} stroke="#ff6b3d" strokeWidth={0.24} />
        </svg>
        <svg data-part="halo" viewBox="0 0 28 30" fill="none" stroke="#fff" strokeWidth={0.1} className="absolute inset-0 size-full"><circle cx={14} cy={14.6} r={9.6} strokeOpacity={0.2} /><circle cx={14} cy={14.6} r={12.1} strokeOpacity={0.1} /></svg>
        <div data-part="lock" className="absolute inset-0 origin-[14em_18.9em] [transform:translateY(-1.9em)_scale(0.86)]">
          <div data-part="echo" className="absolute left-[8.3em] top-[13.2em] size-[11.4em] rounded-[2.75em] border-[0.16em] border-[#00aeef] opacity-0" />
          <svg data-part="bow" viewBox="0 0 28 30" fill="none" className="absolute inset-0 size-full"><path d="M10.5 16.5V10.3a3.5 3.5 0 0 1 7 0V14.6" stroke="#00aeef" strokeWidth={1.75} /></svg>
          <div className="absolute left-[8.3em] top-[13.2em] size-[11.4em] rounded-[2.75em] bg-white">
            <svg data-part="person" viewBox="0 0 24 24" fill="currentColor" className="absolute inset-[2.3em] size-[6.8em] text-[#0068ac]"><circle cx={12} cy={7} r={5} /><path d="M12 13.6c5.6 0 9.6 3.3 9.6 7.6 0 1-.8 1.8-1.8 1.8H4.2c-1 0-1.8-.8-1.8-1.8 0-4.3 4-7.6 9.6-7.6Z" /></svg>
            <span data-part="mark" className="absolute inset-[2.3em] opacity-0"><PlatformMark name="kubernetes" className="size-[6.8em]" /></span>
          </div>
        </div>
        <div data-part="name" className="absolute left-[2em] top-[18.8em] opacity-0"><span className="block text-[1.1em] font-semibold">payments-api</span><span className="mt-[0.2em] block text-[1em] text-white/75">Service account</span></div>
        {REACH.map(([p, n, k], i) => (
          <div key={p} data-part={`to${i}`} className="absolute left-[13em] flex h-[5em] w-[13.4em] items-center gap-[0.9em] rounded-[1.1em] bg-white px-[0.9em] text-[#06263d] opacity-0" style={{ top: `${5.4 + i * 7.5}em` }}>
            <PlatformMark name={p} className="size-[2.5em]" /><span className="min-w-0"><span className="block text-[1.12em] font-semibold">{n}</span><span className="mt-[0.15em] block text-[1em] text-[#4b6273]">{k}</span></span>
            {!i && <span data-part="alarm" className="absolute inset-0 rounded-[inherit] border-[0.22em] border-[#ff6b3d] opacity-0" />}
          </div>
        ))}

        <div data-part="finding" className="absolute inset-x-[1.9em] top-[1.5em] rounded-[1.4em] bg-white p-[1.45em] text-[#06263d] opacity-0">
          <div className="flex items-center justify-between"><span className="text-[1.05em] text-[#4b6273]">Posture finding</span>
            <span className="grid text-[1em] font-semibold *:col-start-1 *:row-start-1 *:rounded-[0.5em] *:px-[0.7em] *:py-[0.25em] *:text-center"><span data-part="open" className="bg-[#fde8e1] text-[#a92d0a]">Critical</span><span data-part="solved" className="bg-[#def3e6] text-[#1b6f41] opacity-0">Resolved</span></span></div>
          <div className="mt-[1.1em] flex items-center gap-[1em]"><span className="grid size-[3.9em] shrink-0 place-items-center rounded-[0.9em] border border-[#d8e6ef]"><PlatformMark name="aws" className="size-[2.5em]" /></span>
            <span><span className="block text-[1.32em] font-semibold">Unused admin access</span><span className="mt-[0.2em] block text-[1.05em] text-[#4b6273]">release-admin</span></span></div>
          <div className="mt-[1.4em] border-t border-[#dfeaf1] pt-[1.2em] text-[1.05em] text-[#4b6273]">Remediation</div>
          {STEPS.map((t, i) => <div key={t} data-part={`step${i}`} className="mt-[0.9em] flex items-center gap-[0.8em] opacity-0"><span className="relative size-[1.7em] rounded-full border-[0.15em] border-[#b7cbd8]"><span data-part={`tick${i}`} className="absolute -inset-[0.15em] grid place-items-center rounded-full bg-[#23824f] text-white opacity-0"><CheckIcon weight="bold" className="size-[1.05em]" /></span></span><span className="text-[1.15em]">{t}</span></div>)}
          <div data-part="act" className="mt-[1.5em] opacity-0"><div data-part="press" className="relative grid h-[3.5em] place-items-center overflow-hidden rounded-[0.9em] bg-[#0068ac] text-white"><span className="text-[1.15em] font-semibold">Approve and fix</span>
            <span data-part="done" className="absolute inset-0 flex items-center justify-center gap-[0.5em] bg-[#23824f] opacity-0"><CheckIcon weight="bold" className="size-[1.3em]" /><span className="text-[1.15em] font-semibold">Fixed</span></span></div></div>
        </div>
        <div className="absolute inset-x-0 top-[27.6em] flex justify-center gap-[0.6em]">{[0, 1, 2].map((i) => <span key={i} className="h-[0.28em] w-[2.6em] overflow-hidden rounded-full bg-white/20"><span data-part={`scene${i}`} className="block size-full origin-left bg-white/80" /></span>)}</div>
      </div>
      <button type="button" onClick={turn} aria-label={playing ? "Pause the animation" : "Play the animation"} className="absolute bottom-1.5 right-1.5 grid size-7 place-items-center rounded-full text-white/60 transition-colors hover:bg-white/15 hover:text-white focus-visible:outline-white">{playing ? <PauseIcon weight="fill" className="size-3.5" /> : <PlayIcon weight="fill" className="size-3.5" />}</button>
    </div>
  );
}
