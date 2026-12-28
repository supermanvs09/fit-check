"use client";
import { LockSimpleIcon } from "@phosphor-icons/react";
import { cn } from "@/lib/cn";
import { Tip } from "./ui";

/** One subject of the settings: what it is about at the left, what can be set at the right. */
export function Section({ title, about, children, actions, id }: { title: string; about?: React.ReactNode; children: React.ReactNode; actions?: React.ReactNode; id?: string }) {
  return (
    <section id={id} aria-label={title} className="@container border-t py-7 first:border-0 first:pt-1">
      <div className="grid gap-x-10 gap-y-4 @min-[46rem]:grid-cols-[15rem_minmax(0,1fr)]">
        <div><h2 className="text-md">{title}</h2>{about && <p className="mt-1 max-w-[60ch] text-ink-2">{about}</p>}{actions && <div className="mt-3 flex flex-wrap gap-2">{actions}</div>}</div>
        <div className="min-w-0">{children}</div>
      </div>
    </section>
  );
}
/** Lines of a setting: its name and what it means, and at the end its value or the switch. */
export const Lines = ({ children, className }: { children: React.ReactNode; className?: string }) => <ul className={cn("divide-y rounded-lg border bg-surface", className)}>{children}</ul>;
export function Line({ name, about, children, fixed, stack }: { name: React.ReactNode; about?: React.ReactNode; children?: React.ReactNode; /** Set by whoever runs the server, with the name of the variable. */ fixed?: string; stack?: boolean }) {
  return (
    <li className={cn("flex gap-x-6 gap-y-3 px-5 py-4", stack ? "flex-col" : "flex-wrap items-center")}>
      <div className={cn("min-w-0", !stack && "flex-1 basis-60")}><p className="font-medium">{name}</p>{about && <div className="text-sm text-ink-2">{about}</div>}</div>
      {children !== undefined && <div className={cn("flex min-w-0 items-center gap-2 wrap-anywhere", !stack && "max-w-full")}>{children}{fixed && <Tip text={<>Set on the server: {fixed}</>}><span tabIndex={0} role="img" aria-label={`Set on the server with ${fixed}`} className="grid size-6 shrink-0 place-items-center rounded-sm text-ink-3"><LockSimpleIcon className="size-4" /></span></Tip>}</div>}
    </li>
  );
}
