/* eslint-disable @next/next/no-img-element -- small pictures from our own server */
import { cn } from "@/lib/cn";

/** The full Deep Algorithms logo. In the dark it is the version with white letters. */
export const Logo = ({ className }: { className?: string }) => (
  <span role="img" aria-label="Deep Algorithms" className={cn("block h-9 w-[162px] shrink-0", className)}>
    <img src="/brand/logo.webp" alt="" width={721} height={160} draggable={false} className="h-full w-auto dark:hidden" />
    <img src="/brand/logo-dark.webp" alt="" width={721} height={160} draggable={false} className="hidden h-full w-auto dark:block" />
  </span>
);
/** Only the D, where there is no room for the name. */
export const Mark = ({ className }: { className?: string }) => <img src="/brand/mark.webp" alt="" width={184} height={192} draggable={false} className={cn("size-8 shrink-0 object-contain", className)} />;

export type SignName = "rocket" | "seedling" | "megaphone" | "newspaper" | "calendar" | "search" | "talk" | "memo" | "handshake" | "idea" | "pencil" | "eyes" | "clock" | "done" | "target";
/** A small picture beside the name of a column. It never carries meaning on its own. */
export const Sign = ({ name, className }: { name: SignName; className?: string }) => <img src={`/signs/${name}.webp`} alt="" width={20} height={20} className={cn("size-5 shrink-0 select-none", className)} draggable={false} />;
