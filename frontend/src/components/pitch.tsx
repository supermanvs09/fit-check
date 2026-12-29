import { ClockIcon, SealCheckIcon, ShieldCheckIcon } from "@phosphor-icons/react";
import { cn } from "@/lib/cn";
import { Film } from "./film";

const MARKS = [["SOC 2 Type II Certified", ShieldCheckIcon], ["ISO 27001 Compliant", SealCheckIcon], ["24/7 Monitoring", ClockIcon]] as const;

/** What the company stands for, in one line. */
export const Marks = ({ className }: { className?: string }) => <ul aria-label="Trust and compliance" className={cn("flex items-center gap-x-5 text-sm", className)}>{MARKS.map(([t, Icon]) => <li key={t} className="flex items-center gap-2 whitespace-nowrap lg:max-xl:gap-1.5"><Icon aria-hidden className="size-[1.4em] shrink-0 text-[#0091d0] sm:text-[#00aeef]" />{t}</li>)}</ul>;

/** The deep part of the card: the name of the product, a small film of what it does, and what the company stands for. A phone shows only the last line, under the form, and a small tablet no film. */
export function Pitch() {
  return (
    <aside className="relative isolate flex min-w-0 flex-col px-9 pb-6 pt-7 text-white max-sm:hidden lg:px-[clamp(1.5rem,3.4vw,5rem)] lg:pb-[clamp(1.25rem,3.4dvh,2.5rem)] lg:pt-[clamp(1.5rem,5dvh,4rem)]">
      <div aria-hidden className="absolute inset-0 -z-10 bg-[url(/brand/lock/board.webp)] bg-cover bg-center opacity-30 film:hidden" />
      <h2 className="relative z-10 text-[clamp(1.5rem,2.5vw,3rem)] font-medium leading-[1.16] lg:whitespace-nowrap tracking-[-0.035em]">NHI Security<span className="block text-[#9cc3dc]">Every machine identity, under control.</span></h2>
      <Film className="mb-7 mt-5 hidden min-h-0 w-full flex-1 film:flex film:max-lg:h-[clamp(16rem,100dvh-52.5rem,26rem)] film:max-lg:flex-none" />
      <Marks className="relative z-10 justify-between border-t border-white/20 pt-5 text-white/85 mt-7 film:mt-0 lg:gap-x-3 lg:text-[clamp(0.75rem,0.92vw,0.875rem)]" />
    </aside>
  );
}
