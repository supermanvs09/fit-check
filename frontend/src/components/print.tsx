"use client";
import { useEffect, useRef } from "react";
import { BITS, ENDS, RUNS } from "./print-lines";

/** The fingerprint of a machine, very large and very quiet. The ridges near the pointer light up and go out again slowly. */
export function Print({ className }: { className?: string }) {
  const box = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const svg = box.current, panel = svg?.parentElement;
    if (!svg || !panel || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ridges = [...svg.querySelectorAll<SVGPathElement>(".ridge")];
    let frame = 0;
    const move = (e: PointerEvent) => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => {
      const m = svg.getScreenCTM(); if (!m) return;
      const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
      BITS.forEach(([, x, y], i) => ridges[i].classList.toggle("lit", Math.hypot(x - p.x, y - p.y) < 74));
    }); };
    const out = () => { cancelAnimationFrame(frame); ridges.forEach((r) => r.classList.remove("lit")); };
    panel.addEventListener("pointermove", move); panel.addEventListener("pointerleave", out);
    return () => { out(); panel.removeEventListener("pointermove", move); panel.removeEventListener("pointerleave", out); };
  }, []);
  return (
    <svg ref={box} aria-hidden viewBox="0 0 920 1130" fill="none" strokeLinecap="round" className={className}>
      {BITS.map(([d], i) => <path key={d} d={d} className="ridge" style={{ "--turn": `${i * 5}ms` } as React.CSSProperties} />)}
      {RUNS.map((d, i) => <path key={d} d={d} pathLength={1000} className="run" style={{ "--turn": `${i * -1300}ms` } as React.CSSProperties} />)}
      {ENDS.filter(([, y]) => y < 560).map(([x, y]) => <circle key={`${x} ${y}`} cx={x} cy={y} r={6} className="end" />)}
    </svg>
  );
}
