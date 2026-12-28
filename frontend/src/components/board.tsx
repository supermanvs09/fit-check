"use client";
import { PlusIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { cn } from "@/lib/cn";
import { Sign, type SignName } from "./mark";
import { Count } from "./ui";

/** Columns side by side. Each is a pale panel with white cards on it. */
export const Board = ({ children, stack, className }: { children: React.ReactNode; stack?: boolean; className?: string }) => (
  <div className={cn("grid gap-3.5", stack ? "max-md:grid-cols-1 md:auto-cols-[minmax(15.5rem,1fr)] md:grid-flow-col md:-mx-8 md:overflow-x-auto md:px-8 md:pb-2" : "-mx-4 auto-cols-[minmax(15.5rem,1fr)] grid-flow-col overflow-x-auto scroll-px-4 px-4 pb-2 md:-mx-8 md:scroll-px-8 md:px-8", className)}>{children}</div>
);
export function Column({ sign, title, count, side, add, children, over, className, ...drop }: { sign: SignName; title: string; count: number; side?: React.ReactNode; add?: { label: string; onClick: () => void; icon?: React.ReactNode }; children?: React.ReactNode; over?: boolean } & Omit<React.ComponentProps<"section">, "title">) {
  return (
    <section aria-label={title} className={cn("flex min-w-0 flex-col rounded-lg bg-canvas p-2.5 ring-inset", over ? "ring-2 ring-brand" : "ring-1 ring-line/60", className)} {...drop}>
      <header className="flex h-10 items-center gap-2 px-1.5 pb-1"><Sign name={sign} /><h2 className="truncate text-lg">{title}</h2><Count n={count} className="bg-active" /><span className="ml-auto shrink-0 text-sm text-ink-2">{side}</span></header>
      <ul className="mt-1 space-y-2.5">{children}</ul>
      {add && <button type="button" onClick={add.onClick} className="mt-1.5 flex h-10 w-fit items-center gap-2.5 rounded-md px-2 font-medium text-ink-2 transition-colors hover:text-ink">{add.icon ?? <PlusIcon className="size-4" />}{add.label}</button>}
    </section>
  );
}
const TITLE = "block w-full text-left text-md font-medium leading-snug after:absolute after:inset-0 after:rounded-lg";
/** One thing on a board: signs, title, one line about it, and under a thin line who and how far. */
export function Card({ top, menu, title, onOpen, href, line, foot, className, ...drag }: { top?: React.ReactNode; menu?: React.ReactNode; title: string; onOpen?: () => void; href?: string; line?: React.ReactNode; foot?: React.ReactNode } & Omit<React.ComponentProps<"li">, "title">) {
  return (
    <li className={cn("relative rounded-lg border bg-surface p-4 shadow-card transition-[border-color,box-shadow] hover:border-line-strong hover:shadow-[0_4px_14px_-4px_hsl(var(--shade)/0.1)]", className)} {...drag}>
      {(top || menu) && <div className="mb-2.5 flex min-h-6 items-center gap-1.5">{top}{menu && <span className="relative z-10 -mr-2 ml-auto">{menu}</span>}</div>}
      {href ? <Link href={href} className={TITLE}>{title}</Link> : <button type="button" onClick={onOpen} className={TITLE}>{title}</button>}
      {line && <div className="mt-1 truncate text-ink-2">{line}</div>}
      {foot && <div className="mt-3.5 flex items-center justify-between gap-2 border-t pt-3">{foot}</div>}
    </li>
  );
}
