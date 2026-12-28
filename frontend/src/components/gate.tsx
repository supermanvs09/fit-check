"use client";
import { MoonIcon, SunIcon } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { Emblem } from "./brand";
import { spoken } from "./labels";
import { Logo } from "./mark";
import { Showcase, WATCHED } from "./showcase";
import { useTheme } from "./theme";
import { Avatar, Button, IconButton } from "./ui";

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
/** Frame for pages outside the workspace: the way in, and on wide screens the product beside it. `who` is the account the step is about. */
export function Gate({ title, about, who, onOther, children }: { title: string; about?: React.ReactNode; who?: string; onOther?: () => void; children: React.ReactNode }) {
  return (
    <main className="grid min-h-dvh grid-cols-[minmax(0,1fr)] bg-surface xl:h-dvh xl:min-h-[40rem] xl:grid-cols-[minmax(31rem,41fr)_59fr] xl:p-3 xl:pl-0">
      <div className="flex min-h-0 flex-col px-6 pb-6 pt-6 md:px-12 md:pb-7 md:pt-9 xl:overflow-y-auto">
        <div className="flex items-center justify-between gap-4"><Logo className="h-11 w-[199px]" /><Light /></div>
        <div key={title} className="step-in mx-auto my-auto w-full shrink-0 max-w-[25rem] py-10 max-md:mt-0 md:min-h-[37rem] xl:[@media(max-height:760px)]:mt-0 xl:[@media(max-height:760px)]:min-h-0 xl:[@media(max-height:760px)]:py-6">
          <h1 className="text-[2.25rem] font-medium leading-[2.625rem] tracking-[-0.03em] text-balance max-md:text-[1.875rem] max-md:leading-9">{title}</h1>
          {about && <div className="mt-3 text-md text-ink-2">{about}</div>}
          {who && (
            <div className="mt-7 flex items-center gap-3 rounded-lg border bg-soft py-2.5 pl-3 pr-2.5">
              <Avatar name={spoken(who)} /><span className="min-w-0 flex-1 truncate">{who}</span>
              {onOther && <Button size="sm" onClick={onOther}>Change</Button>}
            </div>
          )}
          <div className={who ? "mt-6" : "mt-9"}>{children}</div>
        </div>
        <div aria-hidden className="mx-auto mb-7 grid grid-cols-6 gap-3 max-[360px]:grid-cols-4 sm:grid-cols-12 xl:hidden">{WATCHED.map(([k]) => <Emblem key={k} name={k} />)}</div>
        <footer className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 text-sm text-ink-2"><span suppressHydrationWarning>© {new Date().getFullYear()} Deep Algorithms</span><Well /></footer>
      </div>
      <Showcase />
    </main>
  );
}
