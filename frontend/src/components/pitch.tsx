import { CheckCircleIcon } from "@phosphor-icons/react";
import { cn } from "@/lib/cn";

const GAINS = ["Unified inventory of every non-human identity", "Full visibility into what each identity can access", "Least-privilege remediation with approval workflows", "Exposed secrets detection across source code", "Behavioral anomaly detection", "Clear ownership and accountability", "Audit-ready compliance evidence and reporting"];

/** The name of the product on our own picture: a lock on a circuit board, in the blues of the logo (made by `docs/art/lock.py`). The left of the picture is calm, for the words. */
export function Banner({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("flex flex-col justify-center bg-[#03192c] bg-[url(/brand/lock.webp)] bg-cover bg-[position:right_45%] text-white", className)}>{children}</div>;
}
/** What waits behind the door: the name of the product, and seven things it does. */
export function Pitch() {
  return (
    <aside className="flex flex-col overflow-hidden rounded-[1.375rem] bg-[var(--pale)] text-[var(--on)] max-lg:hidden">
      <Banner className="h-[38%] min-h-56 shrink-0 px-9 max-xl:h-56">
        <h2 className="serif whitespace-nowrap text-[clamp(2rem,2.9vw,3.75rem)] leading-none">NHI Security</h2>
        <p className="mt-3.5 max-w-[15em] max-xl:max-w-[11em] text-[clamp(0.9375rem,1.15vw,1.25rem)] leading-snug">Discover, govern and protect every machine identity.</p>
      </Banner>
      <ul className="flex flex-1 flex-col justify-evenly px-9 py-[clamp(1rem,2.4dvh,2.5rem)] text-[clamp(0.9375rem,1.15vw,1.25rem)] leading-snug">{GAINS.map((t) => <li key={t} className="flex items-center gap-[1em]"><CheckCircleIcon aria-hidden weight="fill" className="size-[1.5em] shrink-0 text-[var(--tick)]" />{t}</li>)}</ul>
    </aside>
  );
}
