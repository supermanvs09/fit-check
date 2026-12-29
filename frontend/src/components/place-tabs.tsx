"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/cn";
import { useCan, useGet } from "@/lib/hooks";
import type { Home } from "@/lib/types";
import { Roll, useGlide } from "./motion";
import { itemOf, placeOf } from "./places";

/** The place a page is a tab of, when the page is that tab itself and not something opened from it. */
export function useTab() {
  const path = usePathname(), can = useCan(), place = placeOf(path), item = itemOf(path);
  return place && item && item.href === path && place.items.filter((i) => !i.need || can(i.need)).length > 1 ? { place, item } : null;
}
const few = (n: number) => (n > 99 ? "99+" : String(n));
/** The tabs of a place. Each one is a page with its own address, so it can be opened, shared and gone back to. */
export function PlaceTabs() {
  const at = useTab(), can = useCan(), row = useRef<HTMLUListElement>(null), waiting = useGet<Home>(at?.place.items.some((i) => i.badge) ? "/home" : null).data?.waiting, key = at?.item.href;
  useGlide(row, key, at?.place.label ?? "none");
  useEffect(() => { const el = row.current, on = el?.querySelector<HTMLElement>('[aria-current="page"]'); if (el && on) el.scrollLeft = on.offsetLeft - el.offsetLeft - 24; }, [key]);
  if (!at) return null;
  return (
    <nav aria-label={at.place.label} className={cn("mb-5 max-md:-mx-4", at.place.menu && "min-[1200px]:hidden")}>
      <ul ref={row} className="flex gap-6 overflow-x-auto shadow-[inset_0_-1px_0_var(--line)] [scrollbar-width:none] max-md:px-4">
        {at.place.items.filter((i) => !i.need || can(i.need)).map((i) => {
          const on = i === at.item, n = i.badge && waiting ? waiting[i.badge] : 0;
          return (
            <li key={i.href} className="shrink-0">
              <Link href={i.href} aria-current={on ? "page" : undefined} className={cn("group relative flex items-center gap-2 whitespace-nowrap border-b-2 border-transparent px-0.5 pb-3 pt-1 font-medium transition-colors max-md:pt-2", on ? "text-brand-ink" : " text-ink-2 hover:border-line-strong hover:text-ink")}>
                {on && <span aria-hidden data-glide className="absolute inset-x-0 -bottom-0.5 h-0.5 bg-brand" />}
                <i.icon aria-hidden weight={on ? "fill" : "regular"} className="size-[18px]" />{i.label}
                {n > 0 && <span className={cn("num rounded-full px-1.5 text-xs font-semibold leading-5", on ? "bg-brand text-on-brand" : "bg-sunken text-ink-2")}><Roll n={n} say={few} /></span>}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** The menu of a place with many pages: in groups, at the side, always in sight. On a narrow window the tabs take over. */
export function PlaceMenu() {
  const at = useTab(), can = useCan();
  if (!at?.place.menu) return null;
  const items = at.place.items.filter((i) => !i.need || can(i.need)), groups = [...new Set(items.map((i) => i.group ?? ""))];
  return (
    <nav aria-label={at.place.label} className="sticky top-7 w-[12.5rem] shrink-0 self-start max-[1199px]:hidden">
      <p className="mb-4 px-2.5 text-md font-medium">{at.place.label}</p>
      {groups.map((g) => (
        <div key={g} className="mb-4">
          {g && <p className="mb-1 px-2.5 text-sm text-ink-3">{g}</p>}
          <ul className="space-y-0.5">{items.filter((i) => (i.group ?? "") === g).map((i) => { const on = i === at.item; return <li key={i.href}><Link href={i.href} aria-current={on ? "page" : undefined} className={cn("item flex items-center gap-2.5 rounded-md px-2.5 py-1.5 transition-colors", on ? "bg-active font-medium" : "text-ink-2 hover:bg-sunken hover:text-ink")}><i.icon aria-hidden weight={on ? "fill" : "regular"} className="size-[18px] shrink-0" /><span className="min-w-0 truncate">{i.label}</span></Link></li>; })}</ul>
        </div>
      ))}
    </nav>
  );
}
