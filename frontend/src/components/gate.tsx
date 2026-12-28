"use client";
import { MoonIcon, SunIcon } from "@phosphor-icons/react";
import { useSyncExternalStore } from "react";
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
/** Frame for pages outside the workspace: the way in, and on wide screens a look at what is behind it. `who` is the account the step is about. */
export function Gate({ title, about, who, onOther, foot, children }: { title: string; about?: React.ReactNode; who?: string; onOther?: () => void; foot?: React.ReactNode; children: React.ReactNode }) {
  return (
    <main className="grid min-h-dvh gap-3 p-2.5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
      <div className="flex flex-col rounded-2xl border bg-surface px-5 pb-6 pt-6 md:px-10 md:pt-7">
        <div className="flex items-center justify-between gap-4"><Logo className="h-11 w-[199px]" /><Light /></div>
        <div key={title} className="step-in mx-auto w-full max-w-[25rem] flex-1 pb-10 pt-[clamp(2.5rem,13dvh,9rem)] max-md:pt-12">
          <h1 className="text-[1.875rem] font-medium leading-9 tracking-[-0.02em]">{title}</h1>
          {about && <div className="mt-2 text-ink-2">{about}</div>}
          {who && (
            <div className="mt-6 flex items-center gap-3 rounded-lg border bg-soft py-2 pl-3 pr-2">
              <Avatar name={spoken(who)} /><span className="min-w-0 flex-1 truncate">{who}</span>
              {onOther && <Button size="sm" onClick={onOther}>Change</Button>}
            </div>
          )}
          <div className={who ? "mt-5" : "mt-7"}>{children}</div>
        </div>
        {foot}
        <div className="mt-6 border-t pt-5 xl:hidden">
          <p className="text-center text-sm text-ink-2">Watches every machine identity on</p>
          <div aria-hidden className="mx-auto mt-3 grid max-w-[19rem] grid-cols-6 gap-2.5 sm:max-w-[36rem] sm:grid-cols-12">{WATCHED.map((k) => <Emblem key={k} name={k} className="size-9 justify-self-center" />)}</div>
        </div>
      </div>
      <Showcase />
    </main>
  );
}
