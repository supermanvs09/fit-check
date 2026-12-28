/* eslint-disable @next/next/no-img-element -- the logo comes from our own server */
import { spoken } from "./labels";
import { Pitch } from "./pitch";
import { Avatar } from "./ui";

/** Every step outside the workspace: two cards on a quiet page, what the product does on the left, the step on the right. `who` is the account the step is about, `foot` a line under the form. */
export function Gate({ title, about, who, onOther, foot, children }: { title: string; about?: React.ReactNode; who?: string; onOther?: () => void; foot?: React.ReactNode; children: React.ReactNode }) {
  return (
    <main className="door grid min-h-dvh w-full gap-[clamp(0.75rem,1.4vw,1.75rem)] bg-frame p-[clamp(0.75rem,1.4vw,1.75rem)] lg:grid-cols-[minmax(0,1.32fr)_minmax(25rem,1fr)]">
      <Pitch />
      <section className="flex flex-col rounded-[1.375rem] border border-black/5 bg-surface px-[clamp(1.25rem,3vw,4rem)] py-[clamp(1.5rem,4.6dvh,3.5rem)] shadow-card dark:border-line">
        <div className="mx-auto flex w-full max-w-[26rem] flex-1 flex-col">
          <img src="/brand/logo.webp" alt="Deep Algorithms" width={721} height={160} draggable={false} className="h-9 w-auto self-start dark:hidden" />
          <img src="/brand/logo-dark.webp" alt="Deep Algorithms" width={721} height={160} draggable={false} className="hidden h-9 w-auto self-start dark:block" />
          <p className="mt-9 border-b pb-6 text-[2.5rem] font-semibold leading-none tracking-[-0.04em] lg:hidden">NHI Security</p>
          <div key={title} className="step-in my-auto py-[clamp(1.5rem,3.4dvh,2.5rem)]">
            <h1 className="text-[2rem] font-semibold leading-10 tracking-[-0.026em]">{title}</h1>
            {about && <div className="mt-1 text-md text-ink-2">{about}</div>}
            {who && (
              <div className="mt-6 flex items-center gap-2.5 rounded-lg border bg-soft py-2 pl-2.5 pr-3.5">
                <Avatar name={spoken(who)} /><span className="min-w-0 flex-1 truncate">{who}</span>
                {onOther && <button type="button" onClick={onOther} className="rounded-sm font-medium text-brand-ink hover:underline">Change</button>}
              </div>
            )}
            <div className={who ? "mt-6" : "mt-8"}>{children}</div>
            {foot && <p className="mt-6 text-center text-ink-2">{foot}</p>}
          </div>
          <footer className="text-sm text-ink-3" suppressHydrationWarning>© {new Date().getFullYear()} Deep Algorithms</footer>
        </div>
      </section>
    </main>
  );
}
