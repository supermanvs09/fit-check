"use client";
/* eslint-disable @next/next/no-img-element -- the logo comes from our own server */
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { spoken } from "./labels";
import { Pitch } from "./pitch";
import { Avatar } from "./ui";

/** Asks the service whether it is well, so that nobody blames their password when it is not. */
function Well() {
  const q = useQuery({ queryKey: ["door", "health"], queryFn: () => api.open<{ status: string }>("GET", "/health"), refetchInterval: 60_000, retry: 1 }), bad = q.isError;
  return <span role="status" className="inline-flex items-center gap-2">{(q.data || bad) && <><span aria-hidden className={cn("size-2 rounded-full", bad ? "bg-bad" : "bg-good")} />{bad ? "The service does not answer" : "Service running"}</>}</span>;
}
/** Every step outside the workspace: two cards on a quiet page, the step on the left, what the product does on the right. `who` is the account the step is about, `foot` a line under the form. */
export function Gate({ title, about, who, onOther, foot, children }: { title: string; about?: React.ReactNode; who?: string; onOther?: () => void; foot?: React.ReactNode; children: React.ReactNode }) {
  return (
    <main className="door mx-auto grid min-h-dvh w-full max-w-[100rem] gap-8 px-[5.6vw] py-[clamp(1rem,6dvh,6rem)] max-lg:px-6 max-sm:p-3 lg:grid-cols-2">
      <section className="flex flex-col items-center rounded-[1.375rem] border border-black/5 bg-surface px-6 max-sm:px-4 py-[clamp(1.25rem,4.2dvh,3.5rem)] shadow-card dark:border-line">
        <img src="/brand/logo.webp" alt="Deep Algorithms" width={721} height={160} draggable={false} className="h-9 w-auto dark:hidden" />
        <img src="/brand/logo-dark.webp" alt="Deep Algorithms" width={721} height={160} draggable={false} className="hidden h-9 w-auto dark:block" />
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
        <footer className="text-sm text-ink-3"><Well /></footer>
      </section>
      <Pitch />
    </main>
  );
}
