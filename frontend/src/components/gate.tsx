"use client";
import { MoonIcon, SunIcon } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { spoken } from "./labels";
import { Logo } from "./mark";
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
/** One card in the middle of a calm page, for every step outside the workspace. `who` is the account the step is about, `foot` a line at the bottom of the card. */
export function Gate({ title, about, who, onOther, foot, children }: { title: string; about?: React.ReactNode; who?: string; onOther?: () => void; foot?: React.ReactNode; children: React.ReactNode }) {
  return (
    <main className="relative flex min-h-dvh flex-col bg-frame max-sm:bg-surface">
      <div className="absolute right-5 top-4"><Light /></div>
      <div className="flex flex-1 flex-col sm:items-center sm:px-6 sm:pt-[clamp(1rem,40dvh-16.5rem,11rem)]">
        <div className="w-full overflow-hidden bg-surface sm:max-w-[27.5rem] sm:rounded-2xl sm:border sm:shadow-door">
          <div className="px-10 pb-8 pt-8 max-sm:px-6 max-sm:pt-6">
            <Logo className="h-9 w-[162px]" />
            <div key={title} className="step-in">
              <h1 className="mt-7 text-[1.5rem] font-semibold leading-8 tracking-[-0.02em]">{title}</h1>
              {about && <div className="mt-1.5 text-ink-2">{about}</div>}
              {who && (
                <div className="mt-5 flex items-center gap-2.5 rounded-lg border py-2 pl-2.5 pr-3.5">
                  <Avatar name={spoken(who)} /><span className="min-w-0 flex-1 truncate">{who}</span>
                  {onOther && <button type="button" onClick={onOther} className="rounded-sm font-medium text-brand-ink hover:underline">Change</button>}
                </div>
              )}
              <div className={who ? "mt-5" : "mt-6"}>{children}</div>
            </div>
          </div>
          {foot && <div className="border-t bg-soft px-10 py-4 text-center text-ink-2 max-sm:border-0 max-sm:bg-transparent max-sm:px-6 max-sm:py-0">{foot}</div>}
        </div>
      </div>
      <footer className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1 px-6 pb-5 pt-5 text-sm text-ink-2"><span suppressHydrationWarning>© {new Date().getFullYear()} Deep Algorithms</span><Well /></footer>
    </main>
  );
}
