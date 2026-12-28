import { CheckCircleIcon } from "@phosphor-icons/react";
import { cn } from "@/lib/cn";
import { PlatformMark } from "./brand";

const GAINS = ["Unified inventory of every non-human identity", "End-to-end access path analysis", "Least-privilege remediation with approval workflows", "Exposed secrets detection across source code", "Behavioral anomaly detection", "Clear ownership and accountability", "Audit-ready compliance evidence and reporting"];
/** The places of the small map in per cent. The first three are the dangerous way. */
const STOPS = [["github", 17, 22], ["aws", 50, 50], ["postgres", 83, 22], ["kubernetes", 17, 78], ["vault", 83, 78]] as const;

/** What waits behind the door: the name of the product, a corner of it, and seven things it does. The map is a drawing, not live data. */
export function Pitch() {
  return (
    <aside className="flex flex-col overflow-hidden rounded-[1.375rem] bg-[var(--pale)] text-[var(--on)] max-lg:hidden">
      <div className="flex h-[32%] min-h-52 shrink-0 bg-[var(--strong)]">
        <div className="flex min-w-0 flex-1 flex-col justify-center px-8">
          <h2 className="serif text-[clamp(3rem,min(4.6vw,9dvh),5.75rem)] leading-[0.92]">NHI Security</h2>
          <p className="mt-[clamp(0.5rem,1.6dvh,1rem)] text-[clamp(0.875rem,1.05vw,1.25rem)] leading-snug">Discover, govern and protect every machine identity.</p>
        </div>
        <div aria-hidden className="w-[42%] shrink-0 overflow-hidden bg-[var(--bright)] pl-5 pt-5">
          <div className="flex h-full w-[112%] flex-col rounded-tl-xl bg-white text-[#171717]">
            <div className="flex h-9 shrink-0 items-center gap-1.5 border-b border-[#e6e8ec] pl-3.5 pr-[14%]">{[0, 1, 2].map((i) => <span key={i} className="size-2 rounded-full bg-[#d5d9e0]" />)}<span className="mono ml-auto text-[0.625rem] text-[#5d6470]">Access map</span></div>
            <div className="relative mr-[10.7%] flex-1">
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" fill="none" className="absolute inset-0 size-full [&_path]:[vector-effect:non-scaling-stroke]"><path d="M17 78C36 78 31 50 50 50S64 78 83 78" stroke="#c9ced8" strokeWidth={1.5} /><path d="M17 22C36 22 31 50 50 50S64 22 83 22" stroke="#e5532d" strokeWidth={2} /></svg>
              {STOPS.map(([p, x, y], i) => <span key={p} style={{ left: `${x}%`, top: `${y}%` }} className={cn("absolute grid size-[clamp(2.25rem,3vw,3.5rem)] -translate-1/2 place-items-center rounded-lg border bg-white", i < 3 ? "border-[#e5532d]" : "border-[#dfe2e8]")}><PlatformMark name={p} className="size-[58%]" /></span>)}
            </div>
          </div>
        </div>
      </div>
      <ul className="flex flex-1 flex-col justify-evenly px-12 py-[clamp(1rem,2.4dvh,2.5rem)] text-[clamp(0.9375rem,1.15vw,1.375rem)]">{GAINS.map((t) => <li key={t} className="flex items-center gap-[1.5em]"><CheckCircleIcon aria-hidden className="size-[1.6em] shrink-0" />{t}</li>)}</ul>
    </aside>
  );
}
