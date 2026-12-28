/* eslint-disable @next/next/no-img-element -- the logo comes from our own server */
import { spoken } from "./labels";
import { Marks, Pitch } from "./pitch";
import { Avatar } from "./ui";

/** The light half of the card. The lines keep their width at every size of the card. */
const Bowl = ({ d, light, rest, className }: { d: string; light: string; rest: string; className: string }) => (
  <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none" fill="none" className={`absolute inset-0 -z-10 size-full overflow-visible *:[vector-effect:non-scaling-stroke] ${className}`}>
    <path d={rest} fill="var(--deep)" /><path d={d} stroke="#0068ac" strokeWidth={34} /><path d={d} stroke="#00aeef" strokeWidth={18} />
    <path d={light} stroke="#d3f4ff" strokeWidth={9} className="signal" />
    <path d={d} fill="var(--surface)" />
  </svg>
);

/** Every step outside the workspace: one card on a quiet page. Its light half, where the step is, ends in the curve of the D of the logo, in the two blues of the logo; what the product does is in its deep half. `who` is the account the step is about, `foot` a line under the form. */
export function Gate({ title, about, who, onOther, foot, children }: { title: string; about?: React.ReactNode; who?: string; onOther?: () => void; foot?: React.ReactNode; children: React.ReactNode }) {
  return (
    <main className="door mx-auto grid min-h-dvh w-full max-w-[96rem] px-[4.4vw] py-[clamp(1rem,4dvh,4rem)] max-lg:max-w-[52rem] max-lg:px-6 max-sm:p-3 sm:content-center">
      <div className="grid overflow-hidden rounded-[1.375rem] bg-surface shadow-card dark:ring-1 dark:ring-line lg:grid-cols-2 lg:grid-rows-[minmax(min-content,clamp(38rem,80dvh,48rem))]">
      <section className="relative z-10 flex min-w-0 flex-col items-center px-6 pb-6 pt-[clamp(1.25rem,4.2dvh,3.5rem)] max-sm:px-4 lg:pt-6 lg:pr-10">
        <Bowl d="M-9-9H112V94C70 105.6 30 105.6-12 94Z" light="M112 94C70 105.6 30 105.6-12 94" rest="M0 50H100V101H0Z" className="max-sm:hidden lg:hidden" />
        <Bowl d="M-9-9H85.4L88 0C106 27 106 73 88 100L85.4 109H-9Z" light="M88 0C106 27 106 73 88 100" rest="M50 0H101V100H50Z" className="max-lg:hidden" />
        <img src="/brand/logo.webp" alt="Deep Algorithms" width={721} height={160} draggable={false} className="mt-auto h-13 w-auto max-sm:h-11 dark:hidden" />
        <img src="/brand/logo-dark.webp" alt="Deep Algorithms" width={721} height={160} draggable={false} className="mt-auto hidden h-13 w-auto max-sm:h-11 dark:block" />
        <div key={title} className="step-in mb-auto w-full max-w-[27rem] pb-6 pt-[clamp(1.25rem,3.6dvh,2.25rem)]">
          <h1 className="text-center text-[1.875rem] font-semibold leading-10 tracking-[-0.022em]">{title}</h1>
          {about && <div className="mt-1.5 text-center text-md text-ink-2">{about}</div>}
          {who && (
            <div className="mt-5 flex items-center gap-2.5 rounded-full border bg-surface py-1.5 pl-2 pr-4">
              <Avatar name={spoken(who)} /><span className="min-w-0 flex-1 truncate">{who}</span>
              {onOther && <button type="button" onClick={onOther} className="rounded-sm font-medium underline underline-offset-4">Change</button>}
            </div>
          )}
          <div className="mt-[clamp(1rem,2.8dvh,1.75rem)]">{children}</div>
          {foot && <p className="mt-4 text-center">{foot}</p>}
        </div>
        <Marks className="mb-5 max-w-[27rem] flex-wrap justify-center gap-y-2.5 text-ink-2 sm:hidden" />
        <footer className="text-balance text-center text-sm text-ink-3" suppressHydrationWarning>© {new Date().getFullYear()} Deep Algorithms · Fostering AI. Connecting Minds.</footer>
      </section>
      <Pitch />
      </div>
    </main>
  );
}
