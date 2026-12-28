import { CheckCircleIcon } from "@phosphor-icons/react";
import { Film } from "./film";

const GAINS = ["Unified inventory of every non-human identity", "Full visibility into what each identity can access", "Least-privilege remediation with approval workflows", "Exposed secrets detection across source code", "Behavioral anomaly detection", "Clear ownership and accountability", "Audit-ready compliance evidence and reporting"];

/** What waits behind the door: the name of the product with a small film of it, and seven things it does. One deep surface, light or dark. */
export function Pitch() {
  return (
    <aside className="flex flex-col overflow-hidden rounded-[1.375rem] bg-[var(--deep)] text-white shadow-card max-lg:hidden dark:border">
      <div className="flex h-[49%] min-h-68 shrink-0 gap-4 px-9 pb-7 pt-9">
        <div className="flex min-w-0 flex-1 flex-col justify-center">
          <h2 className="serif whitespace-nowrap text-[clamp(2rem,2.9vw,3.25rem)] leading-none">NHI Security</h2>
          <p className="mt-3.5 max-w-[14em] text-[clamp(0.9375rem,1.15vw,1.125rem)] leading-snug text-white/80">Discover, govern and protect every machine identity.</p>
        </div>
        <Film className="w-[52%] shrink-0 rounded-[0.9rem] ring-1 ring-white/15" />
      </div>
      <ul className="mx-9 flex flex-1 flex-col divide-y divide-white/10 border-t border-white/10 pb-3 text-[clamp(0.9375rem,1.1vw,1.125rem)] leading-snug">{GAINS.map((t) => <li key={t} className="flex flex-1 items-center gap-[0.9em] py-1.5"><CheckCircleIcon aria-hidden weight="fill" className="size-[1.4em] shrink-0 text-[#00aeef]" />{t}</li>)}</ul>
    </aside>
  );
}
