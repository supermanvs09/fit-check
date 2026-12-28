import { EyeIcon, KeyIcon, SealCheckIcon, ShieldCheckIcon } from "@phosphor-icons/react";
import { cn } from "@/lib/cn";
import { Emblem } from "./brand";

const GAINS = [
  { Sign: EyeIcon, name: "Complete visibility", text: "One governed inventory of service accounts, roles, keys and AI agents." },
  { Sign: ShieldCheckIcon, name: "Least privilege", text: "Expose excessive and dormant access, and remove it with approval." },
  { Sign: KeyIcon, name: "Secrets protection", text: "Detect exposed credentials and see every system they open." },
  { Sign: SealCheckIcon, name: "Audit readiness", text: "Evidence on demand, mapped to the frameworks your auditors use." },
];
/** The places of the map in per cent, and what stands there. */
const STOPS = [
  { p: "github", n: "checkout-ci", k: "Pipeline", x: 17, y: 23, hot: true },
  { p: "kubernetes", n: "payments-api", k: "Service account", x: 17, y: 77 },
  { p: "aws", n: "release-admin", k: "Privileged role", x: 50, y: 50, hot: true },
  { p: "postgres", n: "orders-db", k: "Database", x: 83, y: 23, hot: true },
  { p: "vault", n: "payment-keys", k: "Secrets", x: 83, y: 77 },
];
/** A small piece of the product: who gets where, with the dangerous way marked. A drawing, not live data. */
function Map() {
  return (
    <div aria-hidden className="flex h-full flex-col overflow-hidden rounded-xl border border-black/5 bg-surface text-ink shadow-card dark:border-line">
      <div className="flex h-10 shrink-0 items-center justify-between border-b px-4"><span className="font-medium">Access map</span><span className="flex items-center gap-2 text-sm text-bad-ink"><span className="size-2 rounded-full bg-bad" />Critical path</span></div>
      <div className="relative flex-1">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" fill="none" className="absolute inset-0 size-full [&_path]:[vector-effect:non-scaling-stroke]">
          <path d="M17 77C36 77 31 50 50 50M50 50C69 50 64 77 83 77" stroke="var(--line-strong)" strokeWidth={1.5} />
          <path d="M17 23C36 23 31 50 50 50C69 50 64 23 83 23" stroke="var(--bad)" strokeWidth={2} />
        </svg>
        {STOPS.map((s) => (
          <span key={s.n} style={{ left: `${s.x}%`, top: `${s.y}%` }} className={cn("absolute flex w-[29%] -translate-1/2 items-center gap-2.5 rounded-lg border bg-surface p-2 max-xl:gap-2 max-xl:p-1.5 shadow-btn", s.hot && "border-bad/60")}>
            <Emblem name={s.p} className="size-10 max-xl:size-7" /><span className="min-w-0 leading-tight"><span className="block truncate text-sm font-medium">{s.n}</span><span className="block truncate text-xs text-ink-2">{s.k}</span></span>
          </span>
        ))}
      </div>
      <div className="hidden h-11 shrink-0 items-center justify-between gap-4 border-t px-4 [@media(min-height:50rem)]:flex"><span className="truncate"><span className="font-medium">release-admin</span> <span className="text-ink-2">holds access it does not use</span></span><span className="shrink-0 rounded-md bg-wait-soft px-2 py-0.5 text-sm font-medium text-wait-ink">Removal awaits approval</span></div>
    </div>
  );
}
/** What waits behind the door: the name of the product, a piece of it, and what a company gets from it. */
export function Pitch() {
  return (
    <aside className="flex min-h-0 flex-col rounded-[1.375rem] bg-[var(--pale)] p-[clamp(1.75rem,2.9vw,3.75rem)] text-[var(--on)] max-lg:hidden">
      <h2 className="text-[clamp(3.5rem,min(6.5vw,12.5dvh),8rem)] font-semibold leading-none tracking-[-0.045em]">NHI Security</h2>
      <p className="mt-[clamp(0.625rem,1.8dvh,1.25rem)] text-balance text-[clamp(0.9375rem,1.2vw,1.375rem)] leading-normal text-[var(--on-2)]">Discover, govern and protect every <span className="whitespace-nowrap">non-human</span> identity across your enterprise.</p>
      <div className="my-[clamp(1rem,3.2dvh,2.5rem)] min-h-48 flex-1"><Map /></div>
      <ul className="grid grid-cols-2 gap-x-[clamp(1.25rem,2.2vw,3rem)] gap-y-[clamp(0.75rem,2.2dvh,1.75rem)]">{GAINS.map(({ Sign, name, text }) => (
        <li key={name} className="flex gap-3"><Sign aria-hidden weight="fill" className="mt-px size-5 shrink-0 text-[var(--sign)]" /><div><h3 className="text-md font-semibold">{name}</h3><p className="mt-0.5 leading-5 text-[var(--on-2)]">{text}</p></div></li>
      ))}</ul>
    </aside>
  );
}
