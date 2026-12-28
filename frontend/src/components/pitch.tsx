import { ArrowDownIcon, CheckCircleIcon } from "@phosphor-icons/react";
import { PlatformMark } from "./brand";

const GAINS = ["Keep every role, key and agent in one inventory", "Follow who can reach what, path by path", "Find secrets that leaked into your code", "Take away access that nobody uses", "Give every identity a responsible owner", "Notice behaviour that is out of the ordinary", "Hand your auditors a finished report"];
const PATH = [["github", "checkout-deploy", "Pipeline"], ["aws", "release-admin", "Role"], ["postgres", "orders", "Database"], ["vault", "payments-key", "Secret"]];

/** What waits behind the door: a sentence, a corner of the product, and seven things it does. */
export function Pitch() {
  return (
    <aside className="flex flex-col overflow-hidden rounded-[1.375rem] bg-[var(--pale)] text-[var(--on)] max-lg:hidden">
      <div className="flex h-[32%] min-h-52 shrink-0 bg-[var(--strong)]">
        <h2 className="serif flex flex-1 items-center px-8 text-[clamp(1.75rem,2.3vw,3rem)] leading-[1.15]">Know, trace and control every machine identity.</h2>
        <div aria-hidden className="flex w-[37%] shrink-0 justify-center overflow-hidden bg-[var(--bright)] px-3 pt-4">
          <div className="h-[130%] w-full max-w-60 rounded-t-[1.375rem] border-[3px] border-b-0 border-[#0d1b3d] bg-white px-3.5 pt-3.5 text-[#171717]">
            <div className="flex items-center justify-between"><span className="mono text-[0.625rem] text-[#5d6470]">Access path</span><span className="rounded-full bg-[#fdeae4] px-1.5 text-[0.6875rem] font-medium leading-5 text-[#b3341b]">At risk</span></div>
            <ul className="mt-3">{PATH.map(([p, n, k], i) => (
              <li key={p}>
                {i > 0 && <ArrowDownIcon className="my-1.5 ml-[0.4375rem] size-3.5 text-[#8a919e]" />}
                <span className="flex items-center gap-2.5"><PlatformMark name={p} className="size-7 shrink-0" /><span className="min-w-0 leading-tight"><span className="block truncate text-[0.8125rem] font-medium">{n}</span><span className="block text-[0.6875rem] text-[#5d6470]">{k}</span></span></span>
              </li>
            ))}</ul>
          </div>
        </div>
      </div>
      <ul className="flex flex-1 flex-col justify-evenly px-12 py-[clamp(1rem,2.4dvh,2.5rem)] text-[clamp(0.9375rem,1.15vw,1.375rem)]">{GAINS.map((t) => <li key={t} className="flex items-center gap-[1.5em]"><CheckCircleIcon aria-hidden className="size-[1.6em] shrink-0" />{t}</li>)}</ul>
    </aside>
  );
}
