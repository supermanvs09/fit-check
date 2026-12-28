import { CheckCircleIcon } from "@phosphor-icons/react";
import { cn } from "@/lib/cn";
import { Film } from "./film";

const GAINS = ["Unified inventory of every non-human identity", "Full visibility into what each identity can access", "Least-privilege remediation with approval workflows", "Exposed secrets detection across source code", "Behavioral anomaly detection", "Clear ownership and accountability", "Audit-ready compliance evidence and reporting"];

/** The name of the product, with the small film of what it does in a window of its own. */
export function Banner({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("flex overflow-hidden bg-[#0068ac] text-white", className)}><div className="flex min-w-0 flex-1 flex-col justify-center pl-[7.5%] pr-3">{children}</div><Film className="m-2.5 w-[46%] shrink-0 rounded-[0.9rem] max-lg:m-2 max-lg:w-[54%] max-lg:rounded-xl" /></div>;
}
/** What waits behind the door: the name of the product, and seven things it does. */
export function Pitch() {
  return (
    <aside className="flex flex-col overflow-hidden rounded-[1.375rem] bg-[var(--pale)] text-[var(--on)] max-lg:hidden">
      <Banner className="h-[43%] min-h-60 shrink-0">
        <h2 className="serif whitespace-nowrap text-[clamp(2rem,2.75vw,3.25rem)] leading-none">NHI Security</h2>
        <p className="mt-3.5 max-w-[14em] text-[clamp(0.9375rem,1.15vw,1.25rem)] leading-snug">Discover, govern and protect every machine identity.</p>
      </Banner>
      <ul className="flex flex-1 flex-col justify-evenly px-9 py-[clamp(1rem,2.4dvh,2.5rem)] text-[clamp(0.9375rem,1.15vw,1.25rem)] leading-snug">{GAINS.map((t) => <li key={t} className="flex items-center gap-[1em]"><CheckCircleIcon aria-hidden weight="fill" className="size-[1.5em] shrink-0 text-[var(--tick)]" />{t}</li>)}</ul>
    </aside>
  );
}
