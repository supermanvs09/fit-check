"use client";
import { BinocularsIcon, FileTextIcon, PlugsConnectedIcon, PlusCircleIcon, UserPlusIcon, WrenchIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef } from "react";
import { cn } from "@/lib/cn";
import { useCan } from "@/lib/hooks";
import { Logo, Mark } from "./mark";
import { placeOf, PLACES, type Badges, type Place } from "./places";
import { Roll, useGlide } from "./motion";
import { Menu, Tip } from "./ui";

const few = (n: number) => (n > 99 ? "99+" : String(n));

const ROW = "nav flex h-10 [@media(max-height:960px)]:md:h-9 tight:h-[2.125rem] items-center gap-3 rounded-md px-3 text-md tight:text-[0.9rem] tight:gap-2.5 font-medium transition-colors max-md:h-11 rail:justify-center rail:px-0";
const IDLE = "text-ink/80 hover:bg-ink/[0.045] hover:text-ink";

/** In the narrow bar the words are gone, so a hover says them. */
const Named = ({ rail, text, children }: { rail: boolean; text: string; children: React.ReactElement }) => (rail ? <Tip side="right" text={text}>{children}</Tip> : children);

function Spot({ p, badges, rail, onGo }: { p: Place; badges?: Badges; rail: boolean; onGo?: () => void }) {
  const can = useCan(), items = p.items.filter((i) => !i.need || can(i.need)), path = usePathname(), on = p === placeOf(path), n = p.badge && badges ? badges[p.badge] : 0;
  return (
    <li>
      <Named rail={rail} text={n ? `${p.label}, ${n}` : p.label}>
        <Link href={items[0].href} onClick={onGo} aria-current={on ? (path === items[0].href ? "page" : "true") : undefined} className={cn(ROW, "relative", on ? "text-ink" : IDLE)}>
          {on && <span aria-hidden data-glide className="absolute inset-0 -z-10 rounded-md bg-surface shadow-spot dark:bg-active" />}
          <p.icon data-move={p.label === "Settings" ? "turn" : undefined} className="size-5 shrink-0" />
          <span className="min-w-0 flex-1 truncate rail:sr-only">{p.label}</span>
          {n > 0 && <span className="num text-ink-2 rail:absolute rail:right-1 rail:top-0.5 rail:min-w-4 rail:rounded-full rail:bg-ink rail:px-1 rail:text-center rail:text-[10px] rail:leading-4 rail:text-surface"><Roll n={n} say={few} /></span>}
        </Link>
      </Named>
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
  return <Menu align="start" trigger={<button type="button" aria-label="Quick actions" title={rail ? "Quick actions" : undefined} className="btn btn-up group flex h-11 w-full items-center gap-3 rounded-md bg-surface px-3 text-md font-medium shadow-spot rail:justify-center rail:px-0 dark:bg-active"><PlusCircleIcon className="size-5 shrink-0 group-hover:rotate-90" /><span className="rail:hidden">Quick actions</span></button>} items={items} />;
}

export const troubled = (c: { status: string }) => ["auth_failed", "unreachable", "error"].includes(c.status);
/** Everything on the left: the logo, shortcuts, the places in the order of the work, integrations and settings. Which platform the pages show is chosen in the header. */
export function Side({ badges, onGo, onPick, rail = false }: { badges?: Badges; onGo?: () => void; onPick?: () => void; rail?: boolean }) {
  const can = useCan(), nav = useRef<HTMLElement>(null), here = placeOf(usePathname()), spot = (p: Place) => <Spot key={p.label} p={p} badges={badges} rail={rail} onGo={onGo ?? onPick} />;
  useGlide(nav, here?.label);
  return (
    <>
      <div className="space-y-3.5 px-3 pb-1 pt-4 tight:space-y-2.5 tight:pt-3">
        <Link href="/home" onClick={onGo} aria-label="Deep Algorithms, home" className="flex h-11 items-center rounded-md px-3 transition-opacity hover:opacity-80 rail:justify-center rail:px-0">{rail ? <Mark className="size-9" /> : <Logo />}</Link>
        <QuickActions rail={rail} />
      </div>
      <nav ref={nav} aria-label="Main" className="isolate flex min-h-0 flex-1 flex-col max-md:overflow-y-auto">
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 pb-3 pt-2 [scrollbar-width:none] max-md:flex-none max-md:overflow-visible">
          <ul className="shrink-0 space-y-0.5">{PLACES.filter((p) => p.part !== "Low" && (!p.need || can(p.need))).map(spot)}</ul>
        </div>
        <div className="px-3 pb-3 pt-2">
          <ul className="space-y-0.5">
            {PLACES.filter((p) => p.part === "Low").map(spot)}
          </ul>
        </div>
      </nav>
    </>
  );
}
