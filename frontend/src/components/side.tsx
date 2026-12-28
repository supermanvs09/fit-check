"use client";
import { BinocularsIcon, CaretDownIcon, FileTextIcon, InfoIcon, PlugsConnectedIcon, PlusCircleIcon, PlusSquareIcon, UserPlusIcon, WrenchIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";
import { int } from "@/lib/format";
import { useCan, useConnections, useNames, useScope } from "@/lib/hooks";
import type { Connection } from "@/lib/types";
import { PlatformMark } from "./brand";
import { Logo, Mark } from "./mark";
import { isOn, placeOf, PLACES, type Badges, type Place } from "./places";
import { Menu, Tip } from "./ui";

const ROW = "flex h-10 [@media(max-height:800px)]:md:h-9 items-center gap-3 rounded-md border px-3 text-md font-medium transition-colors max-md:h-11 rail:justify-center rail:px-0";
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
            return <li key={i.href}><Link href={i.href} onClick={onGo} aria-current={here ? "page" : undefined} className={cn("flex h-9 items-center gap-2 rounded-md border px-2.5 transition-colors max-md:h-10", here ? cn(ON, "font-medium") : "border-transparent text-ink-2 hover:bg-sunken hover:text-ink")}><span className="min-w-0 flex-1 truncate">{i.label}</span>{m > 0 && <span className="num text-ink-2">{m > 99 ? "99+" : m}</span>}</Link></li>;
          })}
        </ul>
      )}
    </li>
  );
}

function Create({ rail }: { rail: boolean }) {
  const can = useCan();
  const items = [
    ...(can("integrations") ? [{ label: "Connection to a platform", icon: <PlugsConnectedIcon />, href: "/integrations?add=1" }] : []),
    ...(can("write") ? [{ label: "Fix for a finding", icon: <WrenchIcon />, href: "/findings?fix=1" }, { label: "Investigation", icon: <BinocularsIcon />, href: "/investigations?new=1" }] : []),
    ...(can("export") ? [{ label: "Report", icon: <FileTextIcon />, href: "/reports?new=1" }] : []),
    ...(can("users") ? [{ label: "User", icon: <UserPlusIcon />, href: "/users?new=1" }] : []),
  ];
  if (!items.length) return null;
  return <Menu align="start" trigger={<button type="button" aria-label="Create" title={rail ? "Create" : undefined} className="flex h-11 w-full items-center gap-3 rounded-md border bg-surface px-3 text-md font-medium shadow-btn transition-colors hover:border-line-strong rail:justify-center rail:px-0"><PlusCircleIcon className="size-5 shrink-0" /><span className="rail:hidden">Create</span></button>} items={items} />;
}

export const troubled = (c: { status: string }) => ["auth_failed", "unreachable", "error"].includes(c.status);
/** The platforms with the most identities. One press shows only that platform on every page, a second press shows all again. */
function Platforms({ list, rail }: { list: Connection[]; rail: boolean }) {
  const can = useCan(), n = useNames(), scope = useScope(), by = new Map<string, { n: number; bad: boolean }>();
  for (const c of list) { const x = by.get(c.platform) ?? { n: 0, bad: false }; by.set(c.platform, { n: x.n + c.identities, bad: x.bad || troubled(c) }); }
  const all = [...by.entries()].sort((a, b) => b[1].n - a[1].n), top = all.slice(0, 5), only = scope.platforms.length === 1 ? scope.platforms[0] : "", hidden = all.find(([k]) => k === only);
  if (hidden && !top.includes(hidden)) top.splice(4, 1, hidden);
  if (!all.some(([, x]) => x.n > 0)) return null;
  return (
    <>
      <Hr />
      <section>
        <div className="mb-1 flex h-7 items-center justify-between pl-3 pr-1.5 rail:justify-center rail:px-0"><Cap>Platforms</Cap>{can("integrations") && <Tip text="Connect a platform"><Link href="/integrations?add=1" aria-label="Connect a platform" className="grid size-7 place-items-center rounded-md text-ink-3 transition-colors hover:bg-sunken hover:text-ink"><PlusSquareIcon className="size-[18px]" /></Link></Tip>}</div>
        <ul className="space-y-0.5">
          {top.map(([k, x]) => { const on = only === k; return (
            <li key={k}><Named rail={rail} text={on ? "Show all platforms" : `Show only ${n.platform(k)}`}><button type="button" aria-pressed={on} disabled={scope.busy} title={rail ? undefined : on ? "Show all platforms" : `Show only ${n.platform(k)}`} onClick={() => scope.set({ platforms: on ? [] : [k] })} className={cn(ROW, "w-full text-left text-base", on ? ON : IDLE)}>
              <span className="grid size-6 shrink-0 place-items-center rounded-[6px] border bg-white text-[#111318]"><PlatformMark name={k} className="size-3.5" /></span>
              <span className="min-w-0 flex-1 truncate rail:sr-only">{n.short(k)}</span>
              <span className="flex items-center gap-2 rail:hidden">{x.bad && <span className="size-2 rounded-full bg-bad" title="Cannot be read right now" />}<span className="num text-ink-2">{int(x.n)}</span></span>
            </button></Named></li>); })}
        </ul>
      </section>
    </>
  );
}

/** The one line that answers “is what I see up to date?” */
function Reading({ list, onGo, rail }: { list?: Connection[]; onGo?: () => void; rail: boolean }) {
  if (!list) return <div className="h-[74px] rail:h-10" />;
  const bad = list.filter(troubled).length, ok = list.filter((c) => !troubled(c) && c.last_full_sync).length, first = list.filter((c) => !c.last_full_sync && !troubled(c)).length, text = !list.length ? "Nothing is connected yet" : first ? (first === 1 ? "First read is on its way" : `${first} wait for their first read`) : bad ? `${bad} of ${list.length} cannot be read` : "All platforms are read";
  return (
    <Named rail={rail} text={text}>
      <Link href="/integrations" onClick={onGo} className="block rounded-md px-3 py-2.5 text-sm transition-colors hover:bg-sunken rail:grid rail:h-10 rail:place-items-center rail:p-0">
        <span className="flex items-center gap-2 font-medium"><span className={cn("size-2 shrink-0 rounded-full", bad ? "bg-bad" : first ? "bg-progress" : list.length ? "bg-good" : "bg-ink-3")} /><span className="truncate rail:sr-only">{text}</span></span>
        {list.length > 0 && <span className="mt-2 flex items-center gap-2.5 rail:hidden"><span aria-hidden className="block h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--track)]"><span className="block h-full rounded-full bg-progress" style={{ width: `${list.length ? (ok / list.length) * 100 : 0}%` }} /></span><span className="num text-ink-2">{ok} of {list.length} <span className="sr-only">connections are read</span></span></span>}
      </Link>
    </Named>
  );
}

/** Everything on the left: the logo, one button to start something, the places, the platforms, help and settings. */
export function Side({ badges, onGo, rail = false }: { badges?: Badges; onGo?: () => void; rail?: boolean }) {
  const path = usePathname(), help = path === "/help", list = useConnections().data, tight = !onGo && !rail && (placeOf(path)?.items.length ?? 0) > 1 && !placeOf(path)?.low, spot = (p: Place) => <Spot key={p.label} p={p} badges={badges} open={Boolean(onGo)} rail={rail} onGo={onGo} />;
  return (
    <>
      <div className="space-y-3.5 px-3 pb-1 pt-4">
        <Link href="/home" onClick={onGo} aria-label="Deep Algorithms, home" className="flex h-11 items-center rounded-md px-3 rail:justify-center rail:px-0">{rail ? <Mark className="size-9" /> : <Logo />}</Link>
        <Create rail={rail} />
      </div>
      <nav aria-label="Main" className="flex min-h-0 flex-1 flex-col max-md:overflow-y-auto">
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 pt-4 [scrollbar-width:none] max-md:flex-none max-md:overflow-visible">
          <div className="mb-1 flex h-7 items-center px-3 rail:hidden"><Cap>General</Cap></div>
          <ul className="space-y-0.5">{PLACES.filter((p) => !p.low).map(spot)}</ul>
          <div className={tight ? "[@media(max-height:1040px)]:hidden" : ""}>{list && <Platforms list={list} rail={rail} />}</div>
        </div>
        <div className="px-3 pb-3">
          <hr className="mx-3 mb-1.5 border-line rail:mx-1" />
          <Reading list={list} onGo={onGo} rail={rail} />
          <hr className="mx-3 mb-2 mt-1.5 border-line rail:mx-1" />
          <ul className="space-y-0.5">
            <li><Named rail={rail} text="Get help"><Link href="/help" onClick={onGo} aria-current={help ? "page" : undefined} className={cn(ROW, help ? ON : IDLE)}><InfoIcon className="size-5 shrink-0" /><span className="rail:sr-only">Get help</span></Link></Named></li>
            {PLACES.filter((p) => p.low).map(spot)}
          </ul>
        </div>
      </nav>
    </>
  );
}
