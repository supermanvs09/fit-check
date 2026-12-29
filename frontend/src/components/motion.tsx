"use client";
import { Component, useEffect, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { cn } from "@/lib/cn";
import { int } from "@/lib/format";

/* Motion has two jobs here: to say that something worked, and to show where something went. Everything
   else stands still. The rest is CSS, in the part "motion" of globals.css. No library is needed. */
const EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/* ---- the mark of what is chosen glides to the next one ---------------------------------------- */
type Spot = { x: number; y: number; w: number; h: number };
let held: { name: string; spot: Spot } | null = null;
/** Inside `box`, the element with `data-glide` marks what is chosen. When `at` changes, it comes from where it was.
    With a `name` it also does so from one page to the next, where the row itself is made anew. */
export function useGlide(box: React.RefObject<HTMLElement | null>, at: string | undefined, name?: string) {
  const before = useRef<Spot | null>(null);
  useLayoutEffect(() => {
    const el = box.current, mark = el?.querySelector<HTMLElement>("[data-glide]");
    if (!el || !mark || at === undefined) { before.current = null; if (name) held = null; return; }
    const a = el.getBoundingClientRect(), b = mark.getBoundingClientRect(), now = { x: b.left - a.left + el.scrollLeft, y: b.top - a.top + el.scrollTop, w: b.width, h: b.height };
    const was = before.current ?? (name && held?.name === name ? held.spot : undefined);
    before.current = now;
    if (name) held = { name, spot: now };
    if (!was || !was.w || !now.w || (Math.abs(was.x - now.x) < 1 && Math.abs(was.y - now.y) < 1) || still()) return;
    // In a row above another only the place changes: the sidebar may have become narrower since.
    const wide = Math.abs(was.x - now.x) < 1 ? 1 : was.w / now.w;
    mark.animate([{ transformOrigin: "0 0", transform: `translate(${was.x - now.x}px, ${was.y - now.y}px) scale(${wide}, ${was.h / now.h})` }, { transformOrigin: "0 0", transform: "none" }], { duration: 240, easing: EASE });
  }, [box, at, name]);
}

/* ---- a number that changed ------------------------------------------------------------------- */
/** A whole number. It stands still when a page opens. When it changes while somebody looks, only the figures that differ roll, up for more and down for less. */
export function Roll({ n, say = int }: { n: number; say?: (n: number) => string }) {
  const [s, set] = useState({ n, from: "", up: true });
  if (s.n !== n) set({ n, from: say(s.n), up: n > s.n });
  const to = say(n);
  if (!s.from || s.n !== n) return <>{to}</>;
  const len = to.length;
  return (
    <span key={s.from + to} className={cn("roll", !s.up && "roll-down")} onAnimationEnd={(e) => { if ((e.target as HTMLElement).dataset.last) set({ n, from: "", up: true }); }}>
      {[...to].map((c, i) => {
        const back = len - 1 - i, old = s.from[s.from.length - 1 - back] ?? "";
        return old === c ? <span key={back}>{c}</span> : <span key={back} style={{ "--late": `${Math.min(back, 4) * 28}ms` } as React.CSSProperties}><span aria-hidden className="roll-out">{old}</span><span className="roll-in" data-last={first(to, s.from) === i || undefined}>{c}</span></span>;
      })}
    </span>
  );
}
/** The changed figure furthest to the left. It is the last one to arrive. */
const first = (to: string, from: string) => [...to].findIndex((c, i) => from[from.length - (to.length - i)] !== c);

/* ---- what an action became --------------------------------------------------------------------- */
/** A tick that is drawn. */
export const Tick = ({ className, ...p }: React.SVGProps<SVGSVGElement>) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" aria-hidden className={cn("tick", className)} {...p}><path pathLength={1} d="M5 12.8l4.6 4.6L19 7.4" /></svg>;

/** Whether the text reached the clipboard, for the moment in which the button says so. */
export function useCopy(text: string | (() => string)) {
  const [done, set] = useState(false);
  useEffect(() => { if (!done) return; const t = setTimeout(() => set(false), 1600); return () => clearTimeout(t); }, [done]);
  return [done, () => navigator.clipboard.writeText(typeof text === "string" ? text : text()).then(() => set(true), () => toast.error("The browser did not allow copying"))] as const;
}

/* ---- a step that cannot be taken back ------------------------------------------------------------ */
const HOLD = 900;
/** Runs only after it was held for a moment, so nobody does it by a slip. Enter and Space work the same way, and a screen reader, which cannot hold, runs it at once. */
export function HoldButton({ children, onDone, className, disabled }: { children: React.ReactNode; onDone: () => void; className?: string; disabled?: boolean }) {
  const [on, set] = useState(false), t = useRef<ReturnType<typeof setTimeout>>(undefined), touched = useRef(false);
  useEffect(() => () => clearTimeout(t.current), []);
  const start = () => { if (disabled) return; touched.current = true; set(true); clearTimeout(t.current); t.current = setTimeout(() => { set(false); onDone(); }, HOLD); };
  const stop = () => { clearTimeout(t.current); set(false); };
  const key = (e: React.KeyboardEvent) => e.key === "Enter" || e.key === " ";
  return (
    <button type="button" disabled={disabled} data-held={on || undefined} style={{ "--hold": `${HOLD}ms` } as React.CSSProperties} className={cn("hold", className)}
      onPointerDown={(e) => { if (e.button === 0) start(); }} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop} onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => { if (key(e)) { e.preventDefault(); if (!e.repeat) start(); } }} onKeyUp={(e) => { if (key(e)) { e.preventDefault(); stop(); } }} onBlur={stop}
      onClick={() => { if (!touched.current) onDone(); touched.current = false; }}>
      <span>{children}</span><span aria-hidden className="hold-fill"><span>{children}</span></span>
    </button>
  );
}

/* ---- a dialog that leaves ------------------------------------------------------------------------- */
/** Keeps what is inside as it was once `when` is off: a dialog that closes must not lose its words first. */
export class Hold extends Component<{ when: boolean; children: React.ReactNode }> {
  shouldComponentUpdate(next: { when: boolean }) { return next.when; }
  render() { return this.props.children; }
}
/** Put inside a layer that is taken away at once. A picture of the layer goes out in its place, and nothing waits for it. */
export function Leave() {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current?.parentElement;
    return () => {
      if (!el || still()) return;
      const copy = el.cloneNode(true) as HTMLElement, box = el.querySelector<HTMLElement>("[data-scroll]"), top = box?.scrollTop ?? 0;
      queueMicrotask(() => {
        // Still there, or another one of its kind took its place: then nothing left.
        if (el.isConnected || document.querySelector(el.dataset.layer === "shade" ? "[data-layer=shade]:not([data-gone])" : "[data-layer=sheet]:not([data-gone]),[data-layer=box]:not([data-gone])")) return;
        for (const x of [copy, ...copy.querySelectorAll("[id],[name]")]) { x.removeAttribute("id"); x.removeAttribute("name"); }
        for (const a of ["role", "tabindex", "aria-labelledby", "data-state"]) copy.removeAttribute(a);
        copy.setAttribute("aria-hidden", "true"); copy.setAttribute("data-gone", ""); copy.inert = true;
        document.body.append(copy);
        const inner = copy.querySelector<HTMLElement>("[data-scroll]");
        if (inner) inner.scrollTop = top;
        copy.addEventListener("animationend", (e) => { if (e.target === copy) copy.remove(); });
        setTimeout(() => copy.remove(), 400);
      });
    };
  }, []);
  return <span ref={ref} hidden />;
}
