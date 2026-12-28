/* eslint-disable @next/next/no-img-element -- the logo comes from our own server */
import { spoken } from "./labels";
import { Banner, Pitch } from "./pitch";
import { Avatar } from "./ui";

/** Every step outside the workspace: two cards on a quiet page, the step on the left, what the product does on the right. `who` is the account the step is about, `foot` a line under the form. */
export function Gate({ title, about, who, onOther, foot, children }: { title: string; about?: React.ReactNode; who?: string; onOther?: () => void; foot?: React.ReactNode; children: React.ReactNode }) {
  return (
    <main className="door mx-auto grid min-h-dvh w-full max-w-[100rem] gap-8 px-[5.6vw] py-[clamp(1rem,6dvh,6rem)] max-lg:px-6 max-sm:p-3 lg:grid-cols-2">
      <section className="flex flex-col items-center rounded-[1.375rem] border border-black/5 bg-surface px-6 max-sm:px-4 py-[clamp(1.25rem,4.2dvh,3.5rem)] shadow-card dark:border-line">
        <img src="/brand/logo.webp" alt="Deep Algorithms" width={721} height={160} draggable={false} className="h-13 w-auto max-sm:h-11 dark:hidden" />
        <img src="/brand/logo-dark.webp" alt="Deep Algorithms" width={721} height={160} draggable={false} className="hidden h-13 w-auto max-sm:h-11 dark:block" />
        <Banner className="mt-5 h-36 w-full shrink-0 rounded-2xl px-4 lg:hidden [@media(max-height:44rem)]:h-24"><p className="serif text-[clamp(1.125rem,6.2vw,1.875rem)] leading-none">NHI Security</p></Banner>
        <div key={title} className="step-in my-auto w-full max-w-[24.5rem] py-[clamp(1rem,3dvh,2.5rem)]">
          <h1 className="serif text-center text-[2.125rem] leading-10">{title}</h1>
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
        <footer className="text-sm text-ink-3" suppressHydrationWarning>© {new Date().getFullYear()} Deep Algorithms</footer>
      </section>
      <Pitch />
    </main>
  );
}
