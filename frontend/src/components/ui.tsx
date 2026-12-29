"use client";
import { CopyIcon, type Icon } from "@phosphor-icons/react";
import { AlertCircle, ChevronDown, ChevronLeft, Eye, EyeOff, Info, Loader2, SearchX, X } from "lucide-react";
import Link from "next/link";
import { Checkbox as RCheckbox, Dialog as RDialog, DropdownMenu, Popover as RPopover, Switch as RSwitch, Tooltip as RTooltip } from "radix-ui";
import { createContext, useContext, useEffect, useId, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { int, short } from "@/lib/format";
import { outcome } from "@/lib/outcome";
import { Hold, HoldButton, Leave, Roll, Tick, useCopy, useGlide } from "./motion";
import { PlaceMenu, PlaceTabs, useTab } from "./place-tabs";

/* ---- actions ------------------------------------------------------------------------------- */
type Look = "primary" | "plain" | "quiet" | "danger" | "wait" | "bare";
const LOOK: Record<Look, string> = {
  primary: "btn-up bg-brand text-on-brand hover:bg-brand-hover",
  plain: "btn-up bg-surface text-ink border hover:border-line-strong hover:bg-soft shadow-btn",
  quiet: "text-ink-2 hover:bg-sunken hover:text-ink",
  danger: "btn-up bg-surface text-bad-ink border border-line-strong hover:bg-bad-soft hover:border-bad/50",
  bare: "",
  wait: "btn-up bg-wait text-[#3a2a05] hover:brightness-95",
};
/** How a button looks, for the few that are more than a button. */
export const button = (look: Look, size: "sm" | "md", extra?: string) =>
  cn("btn inline-flex shrink-0 select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-medium disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0", size === "sm" ? "h-8 px-3 text-sm max-md:h-9" : "h-9 px-4 text-base max-md:h-11", LOOK[look], extra);

type ButtonProps = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "color"> & { look?: Look; size?: "sm" | "md"; busy?: boolean; ref?: React.Ref<HTMLButtonElement> };
export function Button({ look = "plain", size = "md", busy, className, children, disabled, type = "button", ...p }: ButtonProps) {
  const wait = Boolean(busy), [was, setWas] = useState(wait), [end, setEnd] = useState<"" | "ok" | "no">("");
  if (was !== wait) { setWas(wait); setEnd(wait ? "" : outcome()); }
  return (
    <button type={type} className={button(look, size, cn(end === "no" && "refused", className))} disabled={disabled || busy} aria-busy={busy || undefined} onAnimationEnd={(e) => { if (["mark-stay", "refuse"].includes(e.animationName)) setEnd(""); }} {...p}>
      {wait ? <Loader2 className="mark animate-spin" aria-hidden /> : end === "ok" && <Tick className="mark mark-done" />}
      {children}
    </button>
  );
}
/** Copies `text`, and its sign turns into a tick for a moment. With words it is a button, without them only the sign. */
export function Copy({ text, label, children, ...p }: Omit<ButtonProps, "children" | "onClick"> & { text: string | (() => string); label?: string; children?: React.ReactNode }) {
  const [done, copy] = useCopy(text), sign = <span className="swap" data-on={done || undefined}><CopyIcon /><Tick /></span>;
  return (
    <>
      {children ? <Button {...p} onClick={copy}>{sign}{children}</Button> : <IconButton label={done ? "Copied" : label ?? "Copy"} {...p} onClick={copy}>{sign}</IconButton>}
      <span role="status" className="sr-only">{done ? "Copied" : ""}</span>
    </>
  );
}
export function LinkButton({ look = "plain", size = "md", className, href, external, ...p }: React.ComponentProps<typeof Link> & { look?: Look; size?: "sm" | "md"; external?: boolean }) {
  return external ? <a href={String(href)} target="_blank" rel="noreferrer" className={button(look, size, className)}>{p.children}</a> : <Link href={href} className={button(look, size, className)} {...p} />;
}
export function IconButton({ label, side, className, children, ...p }: ButtonProps & { label: string; side?: "top" | "bottom" | "left" | "right" }) {
  return (
    <Tip text={label} side={side}>
      <button type="button" aria-label={label} className={cn("icon inline-flex size-9 shrink-0 items-center justify-center rounded-md text-ink-2 hover:bg-sunken hover:text-ink disabled:opacity-40 max-md:size-10 [&_svg]:size-[18px]", className)} {...p}>
        {children}
      </button>
    </Tip>
  );
}

export function Tip({ text, children, side }: { text: React.ReactNode; children: React.ReactElement; side?: "top" | "bottom" | "left" | "right" }) {
  return (
    <RTooltip.Root>
      <RTooltip.Trigger asChild>{children}</RTooltip.Trigger>
      <RTooltip.Portal>
        <RTooltip.Content side={side} sideOffset={6} collisionPadding={8} className="fade-in pointer-events-none z-[70] max-w-72 rounded-md bg-ink px-2.5 py-1.5 text-xs text-surface shadow-pop">
          {text}
        </RTooltip.Content>
      </RTooltip.Portal>
    </RTooltip.Root>
  );
}
/** A small ⓘ that explains a term. Works with touch and keyboard, unlike a bare tooltip. */
export function Hint({ children }: { children: React.ReactNode }) {
  return (
    <RPopover.Root>
      <RPopover.Trigger aria-label="Explain" className="icon inline-flex size-5 items-center justify-center rounded-full align-[-4px] text-ink-3 hover:bg-sunken hover:text-ink">
        <Info className="size-3.5" />
      </RPopover.Trigger>
      <RPopover.Portal>
        <RPopover.Content sideOffset={4} collisionPadding={12} className="pop-in z-[70] max-w-80 rounded-lg border bg-surface p-3 text-sm text-ink-2 shadow-pop">{children}</RPopover.Content>
      </RPopover.Portal>
    </RPopover.Root>
  );
}

/* ---- states -------------------------------------------------------------------------------- */
export type Tone = "neutral" | "wait" | "good" | "bad" | "brand";
const TONE: Record<Tone, string> = { neutral: "bg-sunken text-ink-2", wait: "bg-wait-soft text-wait-ink", good: "bg-good-soft text-good-ink", bad: "bg-bad-soft text-bad-ink", brand: "bg-brand-soft text-brand-ink" };
export function Badge({ tone = "neutral", className, children, title }: { tone?: Tone; className?: string; children: React.ReactNode; title?: string }) {
  return <span title={title} className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-sm px-1.5 py-0.5 text-xs font-medium [&_svg]:size-3", TONE[tone], className)}>{children}</span>;
}
/** Names a kind with a colour of its own. The same word always gets the same colour. */
export function Tag({ children, hue, className }: { children: string; hue?: number; className?: string }) {
  return <span className={cn("tag inline-flex max-w-full items-center truncate whitespace-nowrap rounded-sm px-1.5 py-0.5 text-xs font-medium", className)} style={{ "--h": hue ?? hueOf(children) } as React.CSSProperties}>{children}</span>;
}
export const Skeleton = ({ className }: { className?: string }) => <div className={cn("skeleton h-4", className)} aria-hidden />;
export function Loading({ rows = 5, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn("space-y-4 p-4", className)} role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3">
          <Skeleton className="size-8 rounded-full" />
          <div className="flex-1 space-y-1.5">
            <Skeleton className={i % 2 ? "w-2/5" : "w-1/2"} />
            <Skeleton className={cn("h-3", i % 2 ? "w-3/4" : "w-2/3")} />
          </div>
        </div>
      ))}
    </div>
  );
}
export function Problem({ error, retry, className, page }: { page?: boolean; error: { message: string }; retry?: () => void; className?: string }) {
  if (page) return <div role="alert" className="grid min-h-[60vh] place-items-center"><div className="mx-auto flex max-w-md flex-col items-center px-6 text-center"><span aria-hidden className="mb-4 grid size-12 place-items-center rounded-md border bg-surface text-ink-2 shadow-btn"><SearchX className="size-5" /></span><h1 className="text-xl">{error.message}</h1><p className="mt-1.5 text-ink-2">{(error as { status?: number }).status === 404 ? "It may have been removed since, or the address is not complete." : "Nothing was changed. Try again in a moment."}</p><div className="mt-5 flex flex-wrap justify-center gap-2"><Button onClick={() => history.back()}>Go back</Button>{retry && <Button onClick={retry}>Try again</Button>}</div></div></div>;
  return (
    <div role="alert" className={cn("m-4 flex flex-wrap items-center gap-3 rounded-lg bg-bad-soft px-4 py-3 text-bad-ink", className)}>
      <AlertCircle className="size-4 shrink-0" />
      <div className="min-w-0 flex-1">
        {error.message}
      </div>
      {retry && <Button size="sm" onClick={retry}>Try again</Button>}
    </div>
  );
}
export function Empty({ title, children, action, icon: Icon, className }: { title: string; children?: React.ReactNode; action?: React.ReactNode; icon?: React.ComponentType<{ className?: string }>; className?: string }) {
  return (
    <div className={cn("mx-auto flex max-w-md flex-col items-center px-6 py-12 text-center", className)}>
      {Icon && <span className="mb-4 grid size-11 place-items-center rounded-md border bg-surface text-ink-2 shadow-btn"><Icon className="size-5" /></span>}
      <h2 className="text-md">{title}</h2>
      {children && <div className="mt-1 text-ink-2">{children}</div>}
      {action && <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}
type Q<T> = { data?: T; error: { message: string } | null; refetch: () => unknown; isPlaceholderData?: boolean };
/** Loading, error and content for one request, the same way everywhere. */
export function Load<T>({ q, children, skeleton, page }: { page?: boolean; q: Q<T>; children: (d: T) => React.ReactNode; skeleton?: React.ReactNode }) {
  if (q.data !== undefined) return <div className={cn("contents", q.isPlaceholderData && "[&>*]:opacity-60")}>{children(q.data)}</div>;
  if (q.error) return <Problem page={page} error={q.error} retry={() => q.refetch()} />;
  return <>{skeleton ?? <Loading />}</>;
}
export function Note({ tone = "neutral", icon: Icon = Info, children, action, className }: { tone?: Tone; icon?: React.ComponentType<{ className?: string }>; children: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-start gap-x-3 gap-y-2 rounded-md px-4 py-3", TONE[tone], className)}>
      <Icon className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 flex-1 basis-56">{children}</div>
      {action}
    </div>
  );
}

/* ---- layout -------------------------------------------------------------------------------- */
export function Page({ title, about, actions, children, wide, back, face }: { face?: React.ReactNode; title: React.ReactNode; about?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; wide?: boolean; back?: { href: string; label: string } }) {
  const tab = useTab(), menu = tab?.place.menu;
  const page = (
    <>
      <header className={cn("flex flex-wrap items-start justify-between gap-x-6 gap-y-3", tab ? "mb-4" : "mb-5", menu && "min-[1200px]:mb-5")}>
        <div className="min-w-0 flex-1 basis-72">
          {back && <Link href={back.href} className={cn("inline-flex items-center gap-1 text-sm text-ink-2 hover:text-ink", face ? "mb-3" : "mb-1")}><ChevronLeft aria-hidden className="size-3.5" />{back.label}</Link>}
          <div className="flex items-center gap-4">
            {face}
            <div className="min-w-0">
              <h1 title={typeof title === "string" && title.length > 60 ? title : undefined} className={cn("line-clamp-3 wrap-anywhere max-md:text-[1.4rem] max-md:leading-8", typeof title === "string" && title.length > 40 ? "text-[1.375rem] leading-8" : "text-2xl")}>{menu ? <><span className="min-[1200px]:hidden">{tab.place.label}<span className="sr-only">, {tab.item.label}</span></span><span className="max-[1199px]:hidden">{title}</span></> : tab ? <>{tab.place.label}<span className="sr-only">, {tab.item.label}</span></> : title}</h1>
              {about && <div className="mt-0.5 max-w-[110ch] text-ink-2">{about}</div>}
            </div>
          </div>
        </div>
        {actions && <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">{actions}</div>}
      </header>
      <PlaceTabs />
      {children}
    </>
  );
  return <div className={cn("mx-auto w-full px-4 pb-24 pt-5 md:px-8 md:pb-12 md:pt-7", wide || menu ? "max-w-[1600px]" : "max-w-[1240px]", menu && "gap-9 min-[1200px]:flex min-[1200px]:pl-5")}>{menu ? <><PlaceMenu /><div className={cn("min-w-0 flex-1", !wide && "max-w-[1080px]")}>{page}</div></> : page}</div>;
}
export function Panel({ title, about, actions, children, className, body, id }: { title?: React.ReactNode; about?: React.ReactNode; actions?: React.ReactNode; children?: React.ReactNode; className?: string; body?: string; id?: string }) {
  return (
    <section id={id} className={cn("panel min-w-0 rounded-lg border bg-surface", className)}>
      {(title || actions) && (
        <div className={cn("px-5 pt-4", body?.startsWith("p-0") && "pb-3.5")}>
          <div className={cn("flex flex-wrap justify-between gap-x-4 gap-y-3", about ? "items-start" : "items-center")}>
            {title && <div className="min-w-0 flex-1 basis-44"><h2 className="text-md wrap-anywhere">{title}</h2>{about && <p className="max-w-[90ch] text-sm text-ink-2">{about}</p>}</div>}
            {actions && <div className="-my-1 flex flex-wrap items-center gap-2">{actions}</div>}
          </div>
        </div>
      )}
      <div className={cn("p-5", body)}>{children}</div>
    </section>
  );
}
export function Tabs({ value, onChange, items, label, className }: { value: string; onChange: (v: string) => void; items: { key: string; label: React.ReactNode; count?: number; wait?: boolean }[]; label: string; className?: string }) {
  const list = useRef<HTMLDivElement>(null);
  useGlide(list, value);
  useEffect(() => { const el = list.current, on = el?.querySelector<HTMLElement>('[aria-selected="true"]'); if (el && on) el.scrollLeft = on.offsetLeft - el.offsetLeft - 24; }, [value, items.length]);
  return (
    <div ref={list} role="tablist" aria-label={label} className={cn("flex gap-6 overflow-x-auto shadow-[inset_0_-1px_0_var(--line)] [scrollbar-width:none]", className)}
      onKeyDown={(e) => {
        const i = items.findIndex((x) => x.key === value), d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
        if (!d) return;
        const next = items[(i + d + items.length) % items.length];
        onChange(next.key);
        (e.currentTarget.querySelector(`[data-key="${next.key}"]`) as HTMLElement | null)?.focus();
      }}>
      {items.map((t) => {
        const on = t.key === value;
        return (
          <button key={t.key} data-key={t.key} role="tab" type="button" aria-selected={on} tabIndex={on ? 0 : -1} onClick={() => onChange(t.key)}
            className={cn("group relative flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 border-transparent px-1 pb-3 pt-1 font-medium transition-colors max-md:pb-3 max-md:pt-2", on ? "text-brand-ink" : " text-ink-2 hover:border-line-strong hover:text-ink")}>
            {on && <span aria-hidden data-glide className="absolute inset-x-0 -bottom-0.5 h-0.5 bg-brand" />}
            {t.label}
            {t.count !== undefined && t.count > 0 && <Count n={t.count} on={on} className={cn("ml-0.5 transition-colors", !on && "group-hover:bg-active group-hover:text-ink")} />}
          </button>
        );
      })}
    </div>
  );
}
export function Segmented({ value, onChange, items, label }: { value: string; onChange: (v: string) => void; items: { key: string; label: React.ReactNode }[]; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  useGlide(box, value);
  return (
    <div ref={box} role="radiogroup" aria-label={label} className="isolate inline-flex max-w-full overflow-x-auto rounded-md bg-sunken p-[3px] [scrollbar-width:none]">
      {items.map((x) => (
        <button key={x.key} type="button" role="radio" aria-checked={x.key === value} onClick={() => onChange(x.key)} className={cn("relative whitespace-nowrap rounded-[7px] px-3 py-1 text-sm font-medium transition-colors max-md:py-2", x.key === value ? "text-ink" : "text-ink-2 hover:bg-active hover:text-ink")}>
          {x.key === value && <span aria-hidden data-glide className="absolute inset-0 -z-10 rounded-[7px] bg-surface shadow-btn ring-1 ring-line dark:bg-active" />}
          {x.label}
        </button>
      ))}
    </div>
  );
}
const tiny = (n: number) => (n > 9999 ? short(n) : int(n));
/** A number in a small square, beside the name of what it counts. */
export const Count = ({ n, on, className }: { n: number; on?: boolean; className?: string }) => <span className={cn("num inline-block min-w-[1.375rem] rounded-sm px-1 text-center text-xs font-medium leading-[1.375rem]", on ? "bg-brand-soft text-brand-ink" : "bg-sunken text-ink-2", className)}><Roll n={n} say={tiny} /></span>;
/** The same person always gets the same colour. */
const HUES = [62, 145, 185, 232, 262, 300, 335];
export const hueOf = (name: string) => HUES[[...name].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % HUES.length];
export function Avatar({ name, className }: { name: string; className?: string }) {
  const letters = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  return <span aria-hidden className={cn("face inline-flex size-8 shrink-0 select-none items-center justify-center rounded-full bg-[oklch(0.91_0.055_var(--h))] text-xs font-semibold text-[oklch(0.36_0.09_var(--h))] dark:bg-[oklch(0.36_0.06_var(--h))] dark:text-[oklch(0.92_0.05_var(--h))]", className)} style={{ "--h": hueOf(name) } as React.CSSProperties}>{letters || "?"}</span>;
}
/** A sign for things without a face: on its own pale colour when it has one, otherwise in a thin frame. */
export function Tile({ icon: Sign, hue, className }: { icon: Icon; hue?: number; className?: string }) {
  const own = hue !== undefined;
  return <span aria-hidden className={cn("face grid size-9 shrink-0 place-items-center rounded-md", own ? "tag" : "border bg-surface text-ink-2", className)} style={own ? { "--h": hue } as React.CSSProperties : undefined}><Sign className="size-1/2" weight={own ? "fill" : undefined} /></span>;
}
/** How far something is, as a ring. The number stands beside it. */
export function Ring({ value, color = "var(--progress)", className }: { value: number; color?: string; className?: string }) {
  const v = Math.min(100, Math.max(0, value)), round = 2 * Math.PI * 8;
  return (
    <svg viewBox="0 0 20 20" aria-hidden className={cn("still dial size-[18px] shrink-0 -rotate-90", className)}>
      <circle cx="10" cy="10" r="8" fill="none" stroke="var(--track)" strokeWidth="2.6" />
      {v > 0 && <circle cx="10" cy="10" r="8" fill="none" stroke={color} strokeWidth="2.6" strokeLinecap="round" strokeDasharray={`${(v / 100) * round} ${round}`} />}
    </svg>
  );
}
/** Facts about one thing: a thin icon and a grey label, the value beside it. */
export type Row = [label: React.ReactNode, value: React.ReactNode, icon?: React.ComponentType<{ className?: string }>];
export function Rows({ items, className }: { items: Row[]; className?: string }) {
  return (
    <dl className={cn("grid grid-cols-[minmax(7.5rem,auto)_1fr] gap-x-5 gap-y-3.5", className)}>
      {items.map(([k, v, Sign], i) => (
        <div key={i} className="contents">
          <dt className="flex items-start gap-2 text-ink-3">{Sign && <Sign aria-hidden className="mt-[3px] size-4 shrink-0" />}{k}</dt>
          <dd className="min-w-0 wrap-anywhere">{v || <span className="text-ink-3">–</span>}</dd>
        </div>
      ))}
    </dl>
  );
}

/* ---- tables -------------------------------------------------------------------------------- */
/** Columns with a `cut` step aside, lowest number first, while the table does not fit. Everything in them is in the quick look too. */
type Column = React.ReactNode | { label: React.ReactNode; className?: string; cut?: number };
const labelOf = (h: Column) => (h !== null && typeof h === "object" && "label" in h ? h.label : h) as React.ReactNode;
/** What explains itself without its name in front, once a row is an entry of its own. */
const PLAIN = new Set(["Type", "Severity", "Status", "State", "Kind", "Result", "Rights", "Sensitivity", "Works", "Role", "When", "Found on", "Format", "Before and after", "Healthy to critical", "When it works", "Topic", "Person", "May", "Did"]);
/**
 * A table takes what room it gets. First the columns with `cut` go, the lowest number first. When the rest is still too wide,
 * and on a phone always, each row becomes an entry: its name and what can be done on one line, everything else under it.
 * `keep` is for a grid that only makes sense as one, it scrolls sideways instead.
 */
export function Table({ head, children, className, label, keep }: { head: Column[]; children: React.ReactNode; className?: string; label: string; keep?: boolean }) {
  const box = useRef<HTMLDivElement>(null), rule = useRef<HTMLStyleElement>(null), id = useId(), [wide, setWide] = useState(false);
  const cuts = head.flatMap((h, i) => (h !== null && typeof h === "object" && "cut" in h && h.cut ? [[h.cut, i + 1]] : [])).sort((a, b) => a[0] - b[0]).map((x) => x[1]).join(",");
  const names = head.map(labelOf), first = names.findIndex((n) => typeof n === "string" && n !== "" && n !== "When") + 1 || 1, last = names.length, tail = names[last - 1], acts = last > 1 && (typeof tail !== "string" || tail === "" || tail === "Fix");
  const cell = (n: number) => `[data-table="${id}"][data-stack] tbody > tr > :nth-child(${n})`;
  const entry = keep ? "" : `${cell(first)}{order:1;flex:1 1 0;min-width:0}${cell(first)}:has(> :nth-child(2)){flex-flow:column nowrap;align-items:stretch}${first > 1 && typeof names[0] !== "string" ? `${cell(1)}{order:0}` : ""}${acts ? `${cell(last)}{order:1}` : ""}${names.map((n, i) => (typeof n === "string" && n && i + 1 !== first && !(acts && i + 1 === last) && !PLAIN.has(n) ? `${cell(i + 1)}::before{content:${JSON.stringify(n)}}` : "")).join("")}`;
  useEffect(() => {
    const el = box.current!, body = el.querySelector("tbody")!, order = cuts ? cuts.split(",") : [], over = () => el.scrollWidth > el.clientWidth + 1;
    let next = 0;
    const look = () => {
      if (!rule.current) return;
      let css = "";
      rule.current.textContent = "";
      el.removeAttribute("data-stack");
      const small = el.clientWidth < 600;
      if (!small || keep) for (const n of order) { if (!over()) break; css += `[data-table="${id}"] tr > :nth-child(${n}){display:none}`; rule.current.textContent = css; }
      if (!keep && over()) {
        rule.current.textContent = entry;
        for (const td of body.querySelectorAll(":scope > tr > td")) td.toggleAttribute("data-none", /^[–-]?$/.test(td.textContent!.trim()) && !td.querySelector("button,svg,img"));
        el.setAttribute("data-stack", "");
      }
      setWide(over()); // only what is wider than its place needs to be reachable for scrolling by keyboard
    }, soon = () => { cancelAnimationFrame(next); next = requestAnimationFrame(look); };
    let width = 0;
    const size = new ResizeObserver(() => { if (el.clientWidth !== width) { width = el.clientWidth; look(); } }), rows = new MutationObserver(soon);
    size.observe(el); rows.observe(body, { childList: true, subtree: true, characterData: true });
    return () => { size.disconnect(); rows.disconnect(); cancelAnimationFrame(next); };
  }, [cuts, id, entry, keep]);
  return (
    <div ref={box} data-table={id} className={cn("relative overflow-x-auto rounded-[11px]", className)} {...(wide && { tabIndex: 0, role: "region", "aria-label": `${label}, scrolls sideways` })}>
      <style ref={rule} />
      <table className="w-full border-collapse text-left" aria-label={label}>
        <thead>
          <tr className="border-b text-sm text-ink-3">
            {head.map((h, i) => {
              const o = h !== null && typeof h === "object" && "label" in h ? h : { label: h as React.ReactNode, className: "" };
              return <th key={i} scope="col" className={cn("whitespace-nowrap px-3 py-2.5 font-medium first:pl-5 last:pr-5", o.className)}>{o.label || <span className="sr-only">Actions</span>}</th>;
            })}
          </tr>
        </thead>
        <tbody className="[&>tr]:border-b [&>tr:last-child]:border-0 [&_td]:px-3 [&_td]:py-3 [&_td:first-child]:pl-5 [&_td:last-child]:pr-5 [&>tr]:transition-colors [&>tr:hover]:bg-soft">{children}</tbody>
      </table>
    </div>
  );
}
export function Pager({ at, onChange, className }: { at: { page: number; page_size: number; total_count: number; total_pages: number; more?: boolean }; onChange: (page: number) => void; className?: string }) {
  if (at.total_pages < 2) return null;
  const from = (at.page - 1) * at.page_size;
  return (
    <nav aria-label="Pages" className={cn("flex items-center justify-between gap-3 border-t px-5 py-2.5 text-sm text-ink-2", className)}>
      <span className="num">{from + 1}–{Math.min(at.total_count, from + at.page_size)} of {int(at.total_count)}{at.more && " or more"}</span>
      <span className="flex gap-2">
        <Button size="sm" disabled={at.page <= 1} onClick={() => onChange(at.page - 1)}>Previous</Button>
        <Button size="sm" disabled={at.page >= at.total_pages} onClick={() => onChange(at.page + 1)}>Next</Button>
      </span>
    </nav>
  );
}

/* ---- forms --------------------------------------------------------------------------------- */
const FieldId = createContext<{ id?: string; describedBy?: string; invalid?: boolean }>({});
export function Field({ label, help, error, optional, children, className }: { label: React.ReactNode; help?: React.ReactNode; error?: string; optional?: boolean; children: React.ReactNode; className?: string }) {
  const id = useId();
  return (
    <div className={cn("field min-w-0", className)}>
      <label htmlFor={id} className="mb-1 block font-medium">
        {label} {optional && <span className="font-normal text-ink-3">(optional)</span>}
      </label>
      <FieldId.Provider value={{ id, describedBy: help || error ? `${id}-h` : undefined, invalid: Boolean(error) }}>{children}</FieldId.Provider>
      {(error || help) && <p id={`${id}-h`} className={cn("mt-1 text-sm", error ? "text-bad-ink" : "text-ink-2")}>{error ?? help}</p>}
    </div>
  );
}
const control = "w-full rounded-md border border-line-strong bg-surface px-3 text-ink transition-colors hover:border-ink-3/60 focus:border-brand disabled:bg-sunken disabled:text-ink-3 aria-[invalid=true]:border-bad max-md:text-[16px]";
export function Input({ className, icon: Sign, ...p }: React.ComponentProps<"input"> & { icon?: Icon }) {
  const f = useContext(FieldId), input = <input id={f.id} aria-describedby={f.describedBy} aria-invalid={f.invalid || undefined} className={cn(control, "h-9 max-md:h-11", Sign && "peer pl-10", className)} {...p} />;
  return Sign ? <span className="relative block">{input}<Sign aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-[18px] -translate-y-1/2 text-ink-3 transition-colors peer-hover:text-ink-2 peer-focus:text-brand-ink" /></span> : input;
}
/** A password, with a button to look at what was typed and a word when Caps Lock is on. */
export function PasswordInput({ className, ...p }: Omit<React.ComponentProps<typeof Input>, "type">) {
  const [seen, setSeen] = useState(false), [caps, setCaps] = useState(false), look = (e: React.KeyboardEvent) => setCaps(e.getModifierState?.("CapsLock") ?? false);
  return (
    <>
      <span className="relative block">
        <Input {...p} type={seen ? "text" : "password"} autoCapitalize="none" spellCheck={false} className={cn("pr-11", className)} onKeyDown={look} onKeyUp={look} onBlur={() => setCaps(false)} />
        <IconButton side="bottom" label={seen ? "Hide the password" : "Show the password"} aria-pressed={seen} onClick={() => setSeen(!seen)} className="absolute right-1 top-1/2 size-8 -translate-y-1/2 max-md:size-9">{seen ? <EyeOff /> : <Eye />}</IconButton>
      </span>
      <span role="status" className="block text-sm text-ink-2 [&:not(:empty)]:mt-1">{caps && "Caps Lock is on"}</span>
    </>
  );
}
export function Textarea({ className, rows = 4, ...p }: React.ComponentProps<"textarea">) {
  const f = useContext(FieldId);
  return <textarea id={f.id} rows={rows} aria-describedby={f.describedBy} aria-invalid={f.invalid || undefined} className={cn(control, "block field-sizing-content max-h-[60vh] resize-y py-2 leading-relaxed", className)} style={{ minHeight: `${rows * 1.45 + 1}rem` }} {...p} />;
}
export function Select({ className, children, ...p }: React.ComponentProps<"select">) {
  const f = useContext(FieldId);
  return (
    <span className={cn("relative block", className)}>
      <select id={f.id} aria-describedby={f.describedBy} className={cn(control, "h-9 appearance-none pr-8 max-md:h-11")} {...p}>{children}</select>
      <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-3 transition-colors" aria-hidden />
    </span>
  );
}
export function Switch({ checked, onChange, label, help, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: React.ReactNode; help?: React.ReactNode; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="flex items-start gap-3">
      <RSwitch.Root id={id} checked={checked} onCheckedChange={onChange} disabled={disabled} className="relative mt-0.5 h-5 w-9 shrink-0 rounded-full bg-line-strong transition-[background-color,filter] data-[state=checked]:bg-brand disabled:opacity-50 max-md:h-6 max-md:w-11">
        <RSwitch.Thumb className="block size-4 translate-x-0.5 rounded-full bg-white shadow-btn transition-transform data-[state=checked]:translate-x-[18px] max-md:size-5 max-md:data-[state=checked]:translate-x-[22px]" />
      </RSwitch.Root>
      <label htmlFor={id} className="min-w-0">
        <span className="font-medium">{label}</span>
        {help && <span className="block text-sm text-ink-2">{help}</span>}
      </label>
    </div>
  );
}
export function Checkbox({ checked, onChange, label, hidden, disabled }: { checked: boolean | "indeterminate"; onChange: (v: boolean) => void; label: React.ReactNode; hidden?: boolean; disabled?: boolean }) {
  const id = useId();
  return (
    <span className="inline-flex items-start gap-2">
      <RCheckbox.Root id={id} checked={checked} disabled={disabled} onCheckedChange={(v) => onChange(v === true)} aria-label={hidden ? String(label) : undefined} className="relative mt-px flex size-[18px] shrink-0 items-center justify-center rounded-[4px] border border-line-strong bg-surface text-on-brand transition-colors after:absolute after:-inset-2.5 data-[state=checked]:border-brand data-[state=checked]:bg-brand data-[state=indeterminate]:border-brand data-[state=indeterminate]:bg-brand disabled:cursor-not-allowed disabled:bg-sunken data-[state=checked]:disabled:bg-ink-3 data-[state=checked]:disabled:border-ink-3">
        <RCheckbox.Indicator>{checked === "indeterminate" ? <span className="block h-0.5 w-2 bg-current" /> : <Tick className="size-3" />}</RCheckbox.Indicator>
      </RCheckbox.Root>
      {!hidden && <label htmlFor={id} className="min-w-0">{label}</label>}
    </span>
  );
}
/** A list of short values: type, press Enter or comma. With `options` it suggests, and `strict` allows nothing else. */
export function Tags({ value, onChange, options, strict, placeholder, display = (v) => v }: { value: string[]; onChange: (v: string[]) => void; options?: { value: string; label: string }[]; strict?: boolean; placeholder?: string; display?: (v: string) => string }) {
  const f = useContext(FieldId);
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const found = options?.filter((o) => !value.includes(o.value) && (!text || o.label.toLowerCase().includes(text.toLowerCase()))).slice(0, 8) ?? [];
  const add = (v: string) => {
    const s = v.trim();
    const match = options?.find((o) => o.value.toLowerCase() === s.toLowerCase() || o.label.toLowerCase() === s.toLowerCase());
    const next = match?.value ?? (strict ? "" : s);
    if (next && !value.includes(next)) onChange([...value, next]);
    setText("");
    setAt(0);
  };
  const list = `${f.id}-list`;
  return (
    <div className="relative">
      <div className={cn(control, "flex min-h-9 flex-wrap items-center gap-1 px-1.5 py-1 focus-within:border-brand")}>
        {value.map((v) => (
          <span key={v} className="inline-flex items-center gap-1 rounded-sm bg-sunken py-0.5 pl-2 pr-1 text-sm">
            {display(v)}
            <button type="button" aria-label={`Remove ${display(v)}`} onClick={() => onChange(value.filter((x) => x !== v))} className="rounded-sm p-0.5 text-ink-3 hover:bg-line hover:text-ink"><X className="size-3" /></button>
          </span>
        ))}
        <input id={f.id} aria-describedby={f.describedBy} role={options ? "combobox" : undefined} aria-expanded={options ? open && found.length > 0 : undefined} aria-controls={options ? list : undefined} aria-autocomplete={options ? "list" : undefined} value={text} placeholder={value.length ? "" : placeholder}
          onChange={(e) => { setText(e.target.value); setOpen(true); setAt(0); }} onFocus={() => setOpen(true)}
          onBlur={() => { if (text && !strict) add(text); setOpen(false); }}
          onPaste={(e) => {
            const parts = e.clipboardData.getData("text").split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);
            if (parts.length > 1 && !strict) { e.preventDefault(); onChange([...new Set([...value, ...parts])]); }
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" && found.length) { e.preventDefault(); setAt((at + 1) % found.length); }
            else if (e.key === "ArrowUp" && found.length) { e.preventDefault(); setAt((at - 1 + found.length) % found.length); }
            else if ((e.key === "Enter" || e.key === ",") && (text.trim() || (open && found[at] && e.key === "Enter" && options))) { e.preventDefault(); add(options && found[at] && (strict || text) ? found[at].value : text); }
            else if (e.key === "Backspace" && !text) onChange(value.slice(0, -1));
            else if (e.key === "Escape") setOpen(false);
          }}
          className="h-7 min-w-24 flex-1 bg-transparent px-1 outline-none max-md:h-9" />
      </div>
      {options && open && found.length > 0 && (
        <ul id={list} role="listbox" className="pop-in absolute z-40 mt-1 max-h-64 w-full overflow-auto rounded-lg border bg-surface p-1 shadow-pop">
          {found.map((o, i) => (
            <li key={o.value} role="option" aria-selected={i === at} onMouseDown={(e) => { e.preventDefault(); add(o.value); }} className={cn("cursor-pointer rounded-md px-2 py-1.5", i === at ? "bg-sunken" : "hover:bg-sunken")}>{o.label}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ---- overlays ------------------------------------------------------------------------------ */
const shade = "fade-in fixed inset-0 z-50 bg-black/35 dark:bg-black/60";
const cross = "icon inline-flex size-9 shrink-0 items-center justify-center rounded-md text-ink-2 hover:bg-sunken hover:text-ink max-md:size-10";
/** A question in the middle of the page, or with `side` a drawer: a sheet that floats over the page with one thing on it. */
/** A dialog that asks something starts in its first field, not on the cross. On a phone that would open the keyboard at once. */
const firstField = (e: Event) => {
  if (!matchMedia("(pointer: fine)").matches) return;
  const f = (e.currentTarget as HTMLElement).querySelector<HTMLElement>("input:not([disabled],[type=checkbox],[type=radio],[type=date],[type=file]),textarea:not([disabled])");
  if (f) { e.preventDefault(); f.focus(); }
};
export function Dialog({ open, onClose, face, title, about, children, footer, wide, side, tools }: { open: boolean; onClose: () => void; face?: React.ReactNode; title: React.ReactNode; about?: React.ReactNode; children?: React.ReactNode; footer?: React.ReactNode; wide?: boolean; side?: boolean; tools?: React.ReactNode }) {
  return (
    <RDialog.Root open={open} onOpenChange={(v) => !v && onClose()}>
      <RDialog.Portal>
        <RDialog.Overlay data-layer="shade" className={shade}><Leave /></RDialog.Overlay>
        {side ? (
          <RDialog.Content data-layer="sheet" aria-describedby={undefined} className="sheet-in fixed inset-0 z-50 flex flex-col bg-surface shadow-pop outline-none sm:inset-y-2.5 sm:left-auto sm:right-2.5 sm:w-[calc(100vw-1.25rem)] sm:max-w-[36rem] sm:overflow-hidden sm:rounded-2xl">
            <Leave />
            <Hold when={open}>
            <div className="flex h-[60px] shrink-0 items-center justify-between gap-2 border-b px-4 sm:px-6">
              <RDialog.Close aria-label="Close" className={cn(cross, "-ml-2")}><X className="size-5" /></RDialog.Close>
              {tools && <div className="-mr-2 flex items-center gap-1">{tools}</div>}
            </div>
            <div data-scroll className="min-h-0 flex-1 overflow-y-auto px-4 pb-7 pt-6 sm:px-7">
              <div className="flex items-center gap-4">
                {face}
                <div className="min-w-0">
                  <RDialog.Title title={typeof title === "string" && title.length > 60 ? title : undefined} className="line-clamp-4 wrap-anywhere text-[1.625rem] font-medium leading-8 tracking-[-0.016em]">{title}</RDialog.Title>
                  {about && <div className="mt-1 text-ink-2">{about}</div>}
                </div>
              </div>
              <div className="mt-6">{children}</div>
            </div>
            {footer && <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t px-4 py-3.5 sm:px-7">{footer}</div>}
            </Hold>
          </RDialog.Content>
        ) : (
          <RDialog.Content data-layer="box" onOpenAutoFocus={firstField} aria-describedby={undefined} className={cn("pop-in fixed left-1/2 top-1/2 z-50 flex max-h-[90dvh] w-[calc(100vw-1.5rem)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-xl bg-surface shadow-pop outline-none dark:border", wide ? "max-w-3xl" : "max-w-lg")}>
            <Leave />
            <Hold when={open}>
            <div className="flex items-start justify-between gap-4 px-6 pb-4 pt-5">
              <div className="min-w-0">
                <RDialog.Title className="text-lg">{title}</RDialog.Title>
                {about && <p className="mt-0.5 text-ink-2">{about}</p>}
              </div>
              <RDialog.Close aria-label="Close" className={cn(cross, "-mr-2 -mt-1")}><X className="size-5" /></RDialog.Close>
            </div>
            <div data-scroll className="min-h-0 flex-1 overflow-y-auto px-6 pb-6 pt-1">{children}</div>
            {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t px-6 py-4">{footer}</div>}
            </Hold>
          </RDialog.Content>
        )}
      </RDialog.Portal>
    </RDialog.Root>
  );
}
/** For steps that cannot be undone, or that reach other people. Everything else just happens and can be reversed. */
export function Confirm({ open, onClose, onYes, title, children, yes, no = "Cancel", danger, hold, busy, disabled }: { /** It cannot be taken back: the button has to be held. */ hold?: boolean; open: boolean; onClose: () => void; onYes: () => void; title: string; children?: React.ReactNode; yes: string; no?: string; danger?: boolean; busy?: boolean; disabled?: boolean }) {
  return (
    <Dialog open={open} onClose={onClose} title={title} footer={<><Button onClick={onClose}>{no}</Button>{hold && !busy ? <HoldButton disabled={disabled} onDone={onYes} className={button("danger", "md")}>Hold to {yes[0].toLowerCase() + yes.slice(1)}</HoldButton> : <Button look={danger ? "danger" : "primary"} busy={busy} disabled={disabled} onClick={onYes}>{yes}</Button>}</>}>
      <div className="text-ink-2">{children}</div>
    </Dialog>
  );
}
export function Menu({ trigger, items, align = "end" }: { trigger: React.ReactElement; items: (null | { label: React.ReactNode; onSelect?: () => void; href?: string; danger?: boolean; disabled?: boolean; icon?: React.ReactNode; end?: React.ReactNode })[]; align?: "start" | "end" }) {
  const cls = "item flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 outline-none data-[disabled]:cursor-default data-[disabled]:opacity-45 data-[highlighted]:bg-sunken max-md:py-2.5 [&_svg]:size-[18px] [&_svg]:shrink-0 [&_svg]:text-ink-2";
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align={align} sideOffset={5} collisionPadding={8} className="pop-in z-[60] min-w-52 max-w-80 rounded-lg border bg-surface p-1.5 shadow-pop">
          {items.map((it, i) =>
            it === null ? <DropdownMenu.Separator key={i} className="mx-3 my-1.5 h-px bg-line" />
            : it.href ? <DropdownMenu.Item key={i} asChild disabled={it.disabled}><Link href={it.href} className={cls}>{it.icon}{it.label}{it.end && <span className="ml-auto">{it.end}</span>}</Link></DropdownMenu.Item>
            : <DropdownMenu.Item key={i} disabled={it.disabled} onSelect={it.onSelect} className={cn(cls, it.danger && "text-bad-ink [&_svg]:text-bad-ink")}>{it.icon}{it.label}{it.end && <span className="ml-auto pl-3">{it.end}</span>}</DropdownMenu.Item>,
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
