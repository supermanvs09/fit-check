"use client";
import { MoonIcon, SunIcon } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { spoken } from "./labels";
import { Logo } from "./mark";
import { Rack, Rail } from "./rack";
import { useTheme } from "./theme";
import { Avatar, IconButton } from "./ui";

const watch = (f: () => void) => { const o = new MutationObserver(f); o.observe(document.documentElement, { attributeFilter: ["data-theme"] }); return () => o.disconnect(); };
function Light() {
  const [, set] = useTheme(), dark = useSyncExternalStore(watch, () => document.documentElement.dataset.theme === "dark", () => false);
  return <IconButton label={dark ? "Light" : "Dark"} onClick={() => set(dark ? "light" : "dark")}>{dark ? <SunIcon /> : <MoonIcon />}</IconButton>;
}
/** Asks the service whether it is well, so that nobody blames their password when it is not. */
function Well() {
  const q = useQuery({ queryKey: ["door", "health"], queryFn: () => api.open<{ status: string }>("GET", "/health"), refetchInterval: 60_000, retry: 1 }), bad = q.isError;
  return <span role="status" className="inline-flex items-center gap-2">{(q.data || bad) && <><span aria-hidden className={cn("size-2 rounded-full", bad ? "bg-bad" : "bg-good")} />{bad ? "The service does not answer" : "Service running"}</>}</span>;
}
/** Counted in the catalogue of the service. Its test reads this line and fails when a number is no longer true. */
const FACTS: [string, string][] = [["12", "platforms"], ["229", "security checks"], ["6", "standards"]];
/** Two cards, for every step outside the workspace: the form, and beside it what this product is for. `who` is the account the step is about, `foot` a line under the form. */
export function Gate({ title, about, who, onOther, foot, children }: { title: string; about?: React.ReactNode; who?: string; onOther?: () => void; foot?: React.ReactNode; children: React.ReactNode }) {
  return (
    <main className="min-h-dvh bg-frame max-sm:bg-surface sm:p-3">
      <div className="mx-auto grid min-h-dvh max-w-[156rem] gap-3 sm:min-h-[calc(100dvh-1.5rem)] lg:grid-cols-[minmax(29rem,1fr)_minmax(0,1.22fr)]">
        <section className="flex flex-col overflow-hidden bg-surface px-6 sm:rounded-3xl sm:border sm:px-10">
          <div className="door relative -mx-6 hidden overflow-hidden px-4 pt-6 max-lg:[@media(min-height:48rem)]:block sm:-mx-10 sm:px-10"><div aria-hidden className="mx-auto -mb-5 max-w-[34rem]"><Rail from={0} /></div></div>
          <div className="flex h-[5.5rem] items-center justify-between max-sm:h-20"><Logo className="h-9 w-[162px]" /><Light /></div>
          <div className="flex flex-1 flex-col justify-center pb-6 pt-2">
            <div key={title} className="step-in mx-auto w-full max-w-[clamp(23.5rem,21vw,26rem)]">
              <h1 className="text-[1.75rem] font-semibold leading-9 tracking-[-0.028em]">{title}</h1>
              {about && <div className="mt-2 text-md text-ink-2">{about}</div>}
              {who && (
                <div className="mt-6 flex items-center gap-2.5 rounded-lg border py-2 pl-2.5 pr-3.5">
                  <Avatar name={spoken(who)} /><span className="min-w-0 flex-1 truncate">{who}</span>
                  {onOther && <button type="button" onClick={onOther} className="rounded-sm font-medium text-brand-ink hover:underline">Change</button>}
                </div>
              )}
              <div className={who ? "mt-5" : "mt-7"}>{children}</div>
              {foot && <p className="mt-7 text-center text-ink-2">{foot}</p>}
            </div>
          </div>
          <footer className="flex flex-wrap items-center justify-between gap-x-5 gap-y-1 pb-7 text-sm text-ink-2"><span suppressHydrationWarning>© {new Date().getFullYear()} Deep Algorithms</span><Well /></footer>
        </section>
        <aside className="door relative hidden flex-col overflow-hidden rounded-3xl px-[clamp(2.5rem,4.2vw,4.5rem)] py-[clamp(2.25rem,5.5dvh,4rem)] lg:flex">
          <h2 className="max-w-[15ch] text-[clamp(2rem,min(3.35vw,6.2dvh),4.75rem)] font-semibold leading-[1.06] tracking-[-0.035em]">Know every key your software holds.</h2>
          <div className="-mx-5 my-[clamp(1.75rem,4.5dvh,3.5rem)] min-h-72 flex-1 [container-type:size]"><div className="grid h-full place-items-center"><Rack className="w-[min(100cqw,122cqh)]" /></div></div>
          <dl className="grid grid-cols-3 border-t border-[var(--rail)] pt-6">{FACTS.map(([n, t], i) => <div key={t} className={cn("flex flex-col-reverse justify-end", i && "border-l border-[var(--rail)] pl-6")}><dt className="mt-1 text-[var(--door-2)]">{t}</dt><dd className="num text-[1.75rem] font-semibold leading-8 tracking-[-0.02em]">{n}</dd></div>)}</dl>
        </aside>
      </div>
    </main>
  );
}
