import { ClockIcon, SealCheckIcon, ShieldCheckIcon } from "@phosphor-icons/react";
import { cn } from "@/lib/cn";
import { Film } from "./film";

const MARKS = [["SOC 2 Type II Certified", ShieldCheckIcon], ["ISO 27001 Compliant", SealCheckIcon], ["24/7 Monitoring", ClockIcon]] as const;

/** What the company stands for, in one line. */
export const Marks = ({ className }: { className?: string }) => <ul aria-label="Trust and compliance" className={cn("flex items-center gap-x-5 text-sm", className)}>{MARKS.map(([t, Icon]) => <li key={t} className="flex items-center gap-2 whitespace-nowrap lg:max-xl:gap-1.5"><Icon aria-hidden className="size-[1.4em] shrink-0 text-[#0091d0] sm:text-[#00aeef]" />{t}</li>)}</ul>;

/** The deep part of the card: the name of the product, a small film of what it does, and what the company stands for. A phone shows only the last line, under the form, and a small tablet no film. */
export function Pitch() {
  return (
    <aside className="relative isolate flex min-w-0 flex-col px-9 pb-6 pt-7 text-white max-sm:hidden lg:pb-7 lg:px-9 lg:pt-10 lg:max-xl:px-6">
      <div aria-hidden className="absolute inset-0 -z-10 bg-[url(/brand/lock/board.webp)] bg-cover bg-center opacity-30 film:hidden" />
      <div className="relative z-10">
        <h2 className="text-[clamp(1.75rem,2.3vw,2.375rem)] font-semibold leading-tight tracking-[-0.025em]">NHI Security</h2>
        <p className="mt-2 text-[clamp(0.9375rem,1.15vw,1.125rem)] leading-snug text-white/80">Discover, govern and protect every machine identity.</p>
      </div>
      <Film className="my-7 hidden min-h-0 w-full flex-1 film:block film:max-lg:h-[clamp(14rem,100dvh-53rem,24rem)] film:max-lg:flex-none" />
      <Marks className="relative z-10 justify-between border-t border-white/20 pt-5 text-white/85 mt-7 film:mt-0 lg:gap-x-3 lg:text-[clamp(0.75rem,0.92vw,0.875rem)]" />
    </aside>
  );
}
