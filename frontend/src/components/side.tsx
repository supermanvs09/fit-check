"use client";
import { BinocularsIcon, CaretDownIcon, FileTextIcon, InfoIcon, PlugsConnectedIcon, PlusCircleIcon, PlusSquareIcon, UserPlusIcon, WrenchIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { int } from "@/lib/format";
import { useCan, useConnections, useNames, useScope } from "@/lib/hooks";
import type { Place as Connected } from "@/lib/types";
import { PlatformMark } from "./brand";
import { Logo, Mark } from "./mark";
import { isOn, placeOf, PLACES, type Badges, type Place } from "./places";
import { Menu, Tip } from "./ui";

const ROW = "nav flex h-10 [@media(max-height:800px)]:md:h-9 items-center gap-3 rounded-md border px-3 text-md font-medium transition-colors max-md:h-11 rail:justify-center rail:px-0";
const IDLE = "border-transparent text-ink/85 hover:bg-sunken hover:text-ink", ON = "border-line-strong bg-active text-ink";
const Cap = ({ children }: { children: React.ReactNode }) => <h2 className="text-xs font-medium uppercase tracking-[0.06em] text-ink-3 rail:sr-only">{children}</h2>;
const Hr = () => <hr className="mx-3 my-4 border-line rail:mx-1" />;

/** In the narrow bar the words are gone, so a hover says them. */
const Named = ({ rail, text, children }: { rail: boolean; text: string; children: React.ReactElement }) => (rail ? <Tip side="right" text={text}>{children}</Tip> : children);

function Spot({ p, badges, open, rail, onGo }: { p: Place; badges?: Badges; open?: boolean; rail: boolean; onGo?: () => void }) {
  const can = useCan(), items = p.items.filter((i) => !i.need || can(i.need));
  const path = usePathname(), on = p === placeOf(path), n = p.badge && badges ? badges[p.badge] : 0, many = items.length > 1, wide = many && (open || on);
  return (
    <li>
      <Named rail={rail} text={n ? `${p.label}, ${n}` : p.label}>
        <Link href={items[0].href} onClick={onGo} aria-current={on ? (path === items[0].href ? "page" : "true") : undefined} className={cn(ROW, "relative", on && !wide ? ON : on ? cn(IDLE, "text-ink rail:border-line-strong rail:bg-active") : IDLE)}>
          <p.icon className="size-5 shrink-0" />
          <span className="min-w-0 flex-1 truncate rail:sr-only">{p.label}</span>
          {n > 0 && !wide && <span className="num text-ink-2 rail:absolute rail:right-1 rail:top-0.5 rail:min-w-4 rail:rounded-full rail:bg-ink rail:px-1 rail:text-center rail:text-[10px] rail:leading-4 rail:text-surface">{n > 99 ? "99+" : n}</span>}
          {many && <CaretDownIcon aria-hidden className={cn("size-3 text-ink-3 transition-transform rail:hidden", !wide && "-rotate-90", n > 0 && !wide && "hidden")} />}
        </Link>
      </Named>
      {wide && (
        <ul className="relative my-0.5 space-y-0.5 pl-[2.125rem] before:absolute before:inset-y-1.5 before:left-[1.4rem] before:w-px before:bg-line-strong rail:hidden">
          {items.map((i) => {
            const here = isOn(path, i), m = i.badge && badges ? badges[i.badge] : 0;
            return <li key={i.href}><Link href={i.href} onClick={onGo} aria-current={here ? "page" : undefined} className={cn("nav flex h-9 items-center gap-2 rounded-md border px-2.5 transition-colors max-md:h-10", here ? cn(ON, "font-medium") : "border-transparent text-ink-2 hover:bg-sunken hover:text-ink")}><span className="min-w-0 flex-1 truncate">{i.label}</span>{m > 0 && <span className="num text-ink-2">{m > 99 ? "99+" : m}</span>}</Link></li>;
          })}
        </ul>
      )}
    </li>
  );
}

/** Shortcuts to what people start most often. Each opens its form on the page it belongs to, and only what the role allows is listed. */
function QuickActions({ rail }: { rail: boolean }) {
  const can = useCan();
  const items = [
    ...(can("integrations") ? [{ label: "Connect a platform", icon: <PlugsConnectedIcon />, href: "/integrations?add=1" }] : []),
    ...(can("write") ? [{ label: "Fix a finding", icon: <WrenchIcon />, href: "/findings?fix=1" }, { label: "Open an investigation", icon: <BinocularsIcon />, href: "/investigations?new=1" }] : []),
    ...(can("export") ? [{ label: "Make a report", icon: <FileTextIcon />, href: "/reports?new=1" }] : []),
    ...(can("users") ? [{ label: "Add a user", icon: <UserPlusIcon />, href: "/users?new=1" }] : []),
  ];
  if (!items.length) return null;
  return <Menu align="start" trigger={<button type="button" aria-label="Quick actions" title={rail ? "Quick actions" : undefined} className="btn btn-up group flex h-11 w-full items-center gap-3 rounded-md border bg-surface px-3 text-md font-medium shadow-btn hover:border-line-strong rail:justify-center rail:px-0"><PlusCircleIcon className="size-5 shrink-0 group-hover:rotate-90" /><span className="rail:hidden">Quick actions</span></button>} items={items} />;
}

export const troubled = (c: { status: string }) => ["auth_failed", "unreachable", "error"].includes(c.status);
/** How many lines of a list still fit under it. Measured, so that nothing is ever cut in half. */
function useRoom(on: boolean) {
  const box = useRef<HTMLDivElement>(null), [n, set] = useState(5);
  useEffect(() => {
    const el = box.current;
    if (!el || !on) return;
    const measure = () => { const list = el.querySelector("ul"), top = list ? list.offsetTop : 0, row = list?.firstElementChild?.clientHeight ?? 38; set(Math.max(0, Math.floor((el.clientHeight - top + 2) / (row + 2)))); };
    const o = new ResizeObserver(measure);
    o.observe(el); measure();
    return () => o.disconnect();
  }, [on]);
  return [box, on ? n : 99] as const;
}
/** The platforms with the most identities. One press shows only that platform on every page, a second press shows all again. */
function Platforms({ list, rail, all: whole }: { list: Connected[]; rail: boolean; all: boolean }) {
  const can = useCan(), n = useNames(), scope = useScope(), by = new Map<string, { n: number; bad: boolean }>(), [box, room] = useRoom(!whole);
  for (const c of list) { const x = by.get(c.platform) ?? { n: 0, bad: false }; by.set(c.platform, { n: x.n + c.identities, bad: x.bad || troubled(c) }); }
  const most = Math.min(6, room), all = [...by.entries()].sort((a, b) => b[1].n - a[1].n), only = scope.platforms.length === 1 ? scope.platforms[0] : "", chosen = all.find(([k]) => k === only), top = all.slice(0, most);
  if (chosen && most > 0 && !top.includes(chosen)) top.splice(most - 1, 1, chosen);
  if (!all.some(([, x]) => x.n > 0)) return null;
  return (
    <div ref={box} className="relative min-h-0 flex-1 overflow-hidden max-md:flex-none">
      <section aria-label="Platforms" className={cn(most < 1 && "invisible")}>
        <Hr />
        <div className="mb-1 flex h-7 items-center justify-between pl-3 pr-1.5 rail:justify-center rail:px-0"><Cap>Platforms</Cap>{can("integrations") && <Tip text="Connect a platform"><Link href="/integrations?add=1" aria-label="Connect a platform" className="icon grid size-7 place-items-center rounded-md text-ink-3 hover:bg-sunken hover:text-ink"><PlusSquareIcon className="size-[18px]" /></Link></Tip>}</div>
        <ul className="space-y-0.5">
          {(top.length ? top : all.slice(0, 1)).map(([k, x]) => { const on = only === k; return (
            <li key={k}><Named rail={rail} text={on ? "Show all platforms" : `Show only ${n.platform(k)}`}><button type="button" aria-pressed={on} disabled={scope.busy} title={rail ? undefined : on ? "Show all platforms" : `Show only ${n.platform(k)}`} onClick={() => scope.set({ platforms: on ? [] : [k] })} className={cn(ROW, "w-full text-left text-base", on ? ON : IDLE)}>
              <span className="face relative grid size-6 shrink-0 place-items-center rounded-[6px] border bg-white text-[#111318]"><PlatformMark name={k} className="size-3.5" />{x.bad && <span className="absolute -bottom-1 -right-1 size-2.5 rounded-full border-2 border-side bg-bad" title="Cannot be read right now" />}</span>
              <span className="min-w-0 flex-1 truncate rail:sr-only">{n.short(k)}</span>
              <span className="num text-ink-2 rail:hidden">{int(x.n)}</span>
            </button></Named></li>); })}
        </ul>
      </section>
    </div>
  );
}

/** Everything on the left: the logo, one button to start something, the places, the platforms, help and settings. */
export function Side({ badges, onGo, onPick, rail = false }: { badges?: Badges; onGo?: () => void; onPick?: () => void; rail?: boolean }) {
  const path = usePathname(), help = path === "/help", list = useConnections().data, spot = (p: Place) => <Spot key={p.label} p={p} badges={badges} open={Boolean(onGo)} rail={rail} onGo={onGo ?? onPick} />;
  return (
    <>
      <div className="space-y-3.5 px-3 pb-1 pt-4">
        <Link href="/home" onClick={onGo} aria-label="Deep Algorithms, home" className="flex h-11 items-center rounded-md px-3 transition-opacity hover:opacity-80 rail:justify-center rail:px-0">{rail ? <Mark className="size-9" /> : <Logo />}</Link>
        <QuickActions rail={rail} />
      </div>
      <nav aria-label="Main" className="flex min-h-0 flex-1 flex-col max-md:overflow-y-auto">
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 pb-3 pt-4 [scrollbar-width:none] max-md:flex-none max-md:overflow-visible">
          <div className="mb-1 flex h-7 items-center px-3 rail:hidden"><Cap>General</Cap></div>
          <ul className="shrink-0 space-y-0.5">{PLACES.filter((p) => !p.low).map(spot)}</ul>
          {list && <Platforms list={list} rail={rail} all={Boolean(onGo)} />}
        </div>
        <div className="px-3 pb-3">
          <hr className="mx-3 mb-2 border-line rail:mx-1" />
          <ul className="space-y-0.5">
            <li><Named rail={rail} text="Get help"><Link href="/help" onClick={onGo} aria-current={help ? "page" : undefined} className={cn(ROW, help ? ON : IDLE)}><InfoIcon className="size-5 shrink-0" /><span className="rail:sr-only">Get help</span></Link></Named></li>
            {PLACES.filter((p) => p.low).map(spot)}
          </ul>
        </div>
      </nav>
    </>
  );
}
