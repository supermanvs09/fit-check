"use client";
import { cn } from "@/lib/cn";
import { useNames } from "@/lib/hooks";
import { MARKS } from "./brand-marks";
import { Tip } from "./ui";

/** The platform's own mark, in its own colours. */
export function PlatformMark({ name, className }: { name: string; className?: string }) {
  if (name === "ping") return <img src="/brand/ping.webp" alt="" width={120} height={120} draggable={false} className={cn("size-4 shrink-0 rounded-[18%]", className)} />; // eslint-disable-line @next/next/no-img-element -- PingOne publishes its mark only as a picture
  const m = MARKS[name === "azure_devops" ? "azure" : name];
  return m ? <svg viewBox={m[0]} className={cn("size-4 shrink-0", className)} aria-hidden dangerouslySetInnerHTML={{ __html: m[1] }} /> : <span aria-hidden className={cn("grid size-4 shrink-0 place-items-center text-xs font-semibold uppercase", className)}>{name[0]}</span>;
}
/** A platform on its tile. Marks keep their own colours, so the tile stays white in the dark too. */
export function PlatformTile({ name, className, tip }: { name: string; className?: string; tip?: boolean }) {
  const label = useNames().platform(name);
  const tile = <span aria-hidden={!tip} aria-label={tip ? label : undefined} role={tip ? "img" : undefined} className={cn("grid size-9 shrink-0 place-items-center rounded-md border bg-white text-[#111318] shadow-btn", className)}><PlatformMark name={name} className="size-[58%]" /></span>;
  return tip ? <Tip text={label}>{tile}</Tip> : tile;
}
/** Several platforms in one small row, the first ones laid over each other. */
export function PlatformStack({ names, max = 4 }: { names: string[]; max?: number }) {
  return <span aria-hidden className="flex items-center">{names.slice(0, max).map((n, i) => <span key={n} className={cn("grid size-6 place-items-center rounded-full border bg-white text-[#111318] ring-2 ring-surface", i && "-ml-1.5")}><PlatformMark name={n} className="size-3.5" /></span>)}{names.length > max && <span className="num ml-1 text-sm text-ink-2">+{names.length - max}</span>}</span>;
}
