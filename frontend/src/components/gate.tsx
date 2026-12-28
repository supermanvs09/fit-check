"use client";
/* eslint-disable @next/next/no-img-element -- the logo comes from our own server */
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { spoken } from "./labels";
import { Print } from "./print";
import { Avatar } from "./ui";

/** Asks the service whether it is well, so that nobody blames their password when it is not. */
function Well() {
  const q = useQuery({ queryKey: ["door", "health"], queryFn: () => api.open<{ status: string }>("GET", "/health"), refetchInterval: 60_000, retry: 1 }), bad = q.isError;
  return <span role="status" className="inline-flex items-center gap-2">{(q.data || bad) && <><span aria-hidden className={cn("size-2 rounded-full", bad ? "bg-bad" : "bg-good")} />{bad ? "The service does not answer" : "Service running"}</>}</span>;
}
const WORK = [["Discover", "every identity in use"], ["Understand", "what each one can reach"], ["Fix", "what puts you at risk"]];
/** Every step outside the workspace: one dark page, the fingerprint on the left, the step on the right. `who` is the account the step is about, `foot` a line under the form. */
export function Gate({ title, about, who, onOther, foot, children }: { title: string; about?: React.ReactNode; who?: string; onOther?: () => void; foot?: React.ReactNode; children: React.ReactNode }) {
  return (
    <main className="door grid min-h-dvh bg-frame text-ink max-lg:grid-rows-[auto_1fr] lg:grid-cols-[minmax(0,1.04fr)_minmax(28rem,1fr)]">
      <aside className="relative flex flex-col justify-between overflow-clip px-[clamp(1.5rem,5vw,6rem)] py-[clamp(1.5rem,6.5dvh,4.5rem)] max-lg:h-[clamp(7.5rem,20dvh,17rem)] max-lg:border-b lg:border-r">
        <Print className="absolute -right-[16%] top-[-6%] h-[118%] w-auto max-w-none max-lg:-right-10 max-lg:top-[-70%] max-lg:h-[270%]" />
        <img src="/brand/logo-dark.webp" alt="Deep Algorithms" width={721} height={160} draggable={false} className="relative h-9 w-auto self-start" />
        <div className="pointer-events-none relative max-lg:hidden">
          <p className="text-md font-medium text-[var(--accent)]">Non-Human Identity Discovery</p>
          <h2 className="mt-4 text-[clamp(2.25rem,min(3.5vw,6.6dvh),4.25rem)] font-semibold leading-[1.1] tracking-[-0.032em]">Every machine<br />has an identity.</h2>
          <p className="mt-5 max-w-[27rem] text-[clamp(1rem,1.15vw,1.25rem)] leading-[1.6] text-ink-2">See who your workloads, pipelines and agents really are, and what they are allowed to touch.</p>
          <dl className="mt-[clamp(2rem,7dvh,5rem)] flex">{WORK.map(([a, b], i) => <div key={a} className={cn("max-w-[14rem] flex-1", i ? "border-l pl-[clamp(1rem,1.6vw,1.75rem)]" : "", i < 2 && "pr-[clamp(1rem,1.6vw,1.75rem)]")}><dt className="text-md font-semibold">{a}</dt><dd className="mt-1 leading-5 text-ink-2">{b}</dd></div>)}</dl>
        </div>
      </aside>
      <section className="flex flex-col px-6 sm:px-10">
        <div className="flex flex-1 flex-col justify-center py-[clamp(1.5rem,4.4dvh,4rem)]">
          <div key={title} className="step-in mx-auto w-full max-w-[25rem]">
            <h1 className="text-[1.875rem] font-semibold leading-10 tracking-[-0.026em]">{title}</h1>
            {about && <div className="mt-1 text-md text-ink-2">{about}</div>}
            {who && (
              <div className="mt-6 flex items-center gap-2.5 rounded-lg border bg-surface py-2 pl-2.5 pr-3.5">
                <Avatar name={spoken(who)} /><span className="min-w-0 flex-1 truncate">{who}</span>
                {onOther && <button type="button" onClick={onOther} className="rounded-sm font-medium text-brand-ink hover:underline">Change</button>}
              </div>
            )}
            <div className={who ? "mt-6" : "mt-8"}>{children}</div>
            {foot && <p className="mt-8 text-center text-ink-2">{foot}</p>}
          </div>
        </div>
        <footer className="mx-auto flex w-full max-w-[25rem] items-center justify-between pb-[clamp(1.25rem,4dvh,2.5rem)] text-sm text-ink-3"><span suppressHydrationWarning>© {new Date().getFullYear()} Deep Algorithms</span><Well /></footer>
      </section>
    </main>
  );
}
