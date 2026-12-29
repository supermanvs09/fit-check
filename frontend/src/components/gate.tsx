/* eslint-disable @next/next/no-img-element -- the logo comes from our own server */
import { spoken } from "./labels";
import { Marks, Pitch } from "./pitch";
import { Avatar } from "./ui";

/** Every step outside the workspace: one deep picture over the whole window, whatever its size, with what the product does on the left. The step lies on it as a white sheet on the right, so there is no line where two halves meet. `who` is the account the step is about, `foot` a line under the form. */
export function Gate({ title, about, who, onOther, foot, children }: { title: string; about?: React.ReactNode; who?: string; onOther?: () => void; foot?: React.ReactNode; children: React.ReactNode }) {
  return (
    <main className="door grid min-h-dvh w-full sm:bg-[var(--deep)]">
      <div className="relative grid min-w-0 overflow-hidden sm:p-3.5 sm:max-lg:grid-rows-[1fr_auto] lg:grid-cols-[minmax(0,54fr)_minmax(0,46fr)]">
      <section className="relative z-20 flex min-w-0 flex-col items-center rounded-[1.25rem] bg-surface px-6 pb-6 pt-[clamp(1.25rem,4.2dvh,3.5rem)] max-sm:rounded-none max-sm:px-4 lg:order-2 lg:pt-6">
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
