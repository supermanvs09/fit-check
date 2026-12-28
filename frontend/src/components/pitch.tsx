import { ClockIcon, SealCheckIcon, ShieldCheckIcon } from "@phosphor-icons/react";
import { cn } from "@/lib/cn";
import { Film } from "./film";

const MARKS = [["SOC 2 Type II Certified", ShieldCheckIcon], ["ISO 27001 Compliant", SealCheckIcon], ["24/7 Monitoring", ClockIcon]] as const;

/** What the company stands for, in one line. */
export const Marks = ({ className }: { className?: string }) => <ul aria-label="Trust and compliance" className={cn("flex items-center gap-x-5 text-sm", className)}>{MARKS.map(([t, Icon]) => <li key={t} className="flex items-center gap-2 whitespace-nowrap lg:max-xl:gap-1.5"><Icon aria-hidden className="size-[1.4em] shrink-0 text-[#0091d0] sm:text-[#00aeef]" />{t}</li>)}</ul>;

/** The deep half of the card: the name of the product, a small film of what it does in the middle, and what the company stands for. A phone shows only the last line, under the form, and a small tablet no film. */
export function Pitch() {
  return (
    <aside className="flex min-w-0 flex-col items-center bg-[var(--deep)] px-9 pb-6 pt-14 text-center text-white max-sm:hidden lg:pl-[9%] lg:pr-8 lg:pt-8">
      <h2 className="text-[clamp(1.875rem,2.5vw,2.75rem)] font-semibold leading-tight tracking-[-0.022em]">NHI Security</h2>
      <p className="mt-1.5 text-[clamp(0.9375rem,1.1vw,1.0625rem)] leading-snug text-white/75">Discover, govern and protect every machine identity.</p>
      <Film className="my-6 hidden min-h-0 w-full max-w-[33rem] flex-1 rounded-[1.25rem] ring-1 ring-white/10 film:block film:max-lg:aspect-[1.25] film:max-lg:max-w-[21rem] film:max-lg:flex-none" />
      <Marks className="w-full max-w-[34rem] justify-between text-white/75 lg:max-xl:justify-center max-lg:mt-5 film:mt-0 lg:text-[clamp(0.6875rem,0.9vw,0.875rem)]" />
    </aside>
  );
}
