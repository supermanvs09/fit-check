"use client";
/* eslint-disable @next/next/no-img-element -- the logo comes from our own server */
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { spoken } from "./labels";
import { Key } from "./key";
import { Avatar } from "./ui";

/** Asks the service whether it is well, so that nobody blames their password when it is not. */
function Well() {
  const q = useQuery({ queryKey: ["door", "health"], queryFn: () => api.open<{ status: string }>("GET", "/health"), refetchInterval: 60_000, retry: 1 }), bad = q.isError;
  return <span role="status" className="inline-flex items-center gap-2">{(q.data || bad) && <><span aria-hidden className={cn("size-2 rounded-full", bad ? "bg-bad" : "bg-good")} />{bad ? "The service does not answer" : "Service running"}</>}</span>;
}
const WORK = [["Inventory", "roles, keys, agents"], ["Access paths", "who can reach what"], ["Leaked secrets", "found in your code"]];
/** Every step outside the workspace: one dark page, the statement on the left, the step on the right. `who` is the account the step is about, `foot` a line under the form. */
export function Gate({ title, about, who, onOther, foot, children }: { title: string; about?: React.ReactNode; who?: string; onOther?: () => void; foot?: React.ReactNode; children: React.ReactNode }) {
  return (
    <main className="door grid min-h-dvh bg-frame text-ink max-lg:grid-rows-[auto_1fr] lg:grid-cols-2">
      <aside className="relative flex flex-col justify-between overflow-clip px-[clamp(1.5rem,4.8vw,7rem)] py-[clamp(1.75rem,7.4dvh,5rem)] max-lg:h-[clamp(7rem,17dvh,13rem)] max-lg:justify-center max-lg:border-b lg:border-r">
        <Key className="absolute inset-0 size-full" />
        <img src="/brand/logo-dark.webp" alt="Deep Algorithms" width={721} height={160} draggable={false} className="relative h-9 w-auto self-start" />
        <div className="relative max-lg:hidden">
          <h2 className="text-[clamp(2.125rem,2.85vw,3.75rem)] font-semibold leading-[1.19] tracking-[-0.018em]">Every machine identity,<br />checked key by key.</h2>
          <p className="mt-3 max-w-[31em] text-[clamp(0.9375rem,1.1vw,1.375rem)] leading-[1.48] text-ink-2">Find the workloads, pipelines and agents in your cloud, see what they can reach, and close what should not be open.</p>
        </div>
        <dl className="relative flex max-lg:hidden">{WORK.map(([a, b], i) => <div key={a} className={cn(i > 0 && "ml-[clamp(1rem,1.6vw,2rem)] border-l pl-[clamp(1rem,1.6vw,2rem)]")}><dt className="whitespace-nowrap text-[clamp(1rem,1.3vw,1.5rem)] font-semibold leading-snug">{a}</dt><dd className="whitespace-nowrap text-[clamp(0.8125rem,1vw,1.1875rem)] leading-normal text-ink-2">{b}</dd></div>)}</dl>
      </aside>
      <section className="flex flex-col px-6 sm:px-10">
        <div className="flex flex-1 flex-col justify-center py-[clamp(1.5rem,4.4dvh,4rem)]">
          <div key={title} className="step-in mx-auto w-full max-w-[clamp(26rem,35vw,36rem)]">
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
        <footer className="mx-auto flex w-full max-w-[clamp(26rem,35vw,36rem)] items-center justify-between pb-[clamp(1.25rem,4dvh,2.5rem)] text-sm text-ink-3"><span suppressHydrationWarning>© {new Date().getFullYear()} Deep Algorithms</span><Well /></footer>
      </section>
    </main>
  );
}
