"use client";
import { cn } from "@/lib/cn";
import { bandOf, BAND } from "./labels";
import { Roll } from "./motion";

const R = 82, X = 100, Y = 96, W = 15;
const at = (v: number, r = R): [number, number] => { const a = Math.PI * (1 - v / 100); return [X + r * Math.cos(a), Y - r * Math.sin(a)]; };
const arc = (a: number, b: number, r = R) => { const [x1, y1] = at(a, r), [x2, y2] = at(b, r); return `M${x1.toFixed(2)},${y1.toFixed(2)}A${r},${r} 0 0 1 ${x2.toFixed(2)},${y2.toFixed(2)}`; };

/** The posture score as a half circle: how full it is, in the colour of its band, with the limits of the bands marked outside it. */
export function Gauge({ score, grade, note, className }: { score: number | null; grade?: string | null; note?: React.ReactNode; className?: string }) {
  const band = score === null ? null : bandOf(score), v = score === null ? 0 : Math.max(1.5, Math.min(100, score));
  return (
    <figure className={cn("mx-auto w-full max-w-[20rem]", className)}>
      <div className="relative">
        <svg viewBox="-4 -14 208 120" role="meter" aria-label="Posture score" aria-valuemin={0} aria-valuemax={100} aria-valuenow={score ?? undefined} aria-valuetext={score === null ? "Not scored yet" : `${score} of 100, ${BAND[band!][0]}`} className="block w-full overflow-visible">
          <path d={arc(0, 100)} fill="none" stroke="var(--track)" strokeWidth={W} strokeLinecap="round" />
          {score !== null && <path d={arc(0, v)} fill="none" stroke={`var(--band-${band})`} strokeWidth={W} strokeLinecap="round" className="gauge" pathLength={100} />}
          {[40, 60, 80].map((t) => { const [x1, y1] = at(t, R + 11), [x2, y2] = at(t, R + 14.5), [x, y] = at(t, R + 21); return <g key={t} aria-hidden><line x1={x1} y1={y1} x2={x2} y2={y2} stroke="var(--line-strong)" strokeWidth="1.2" /><text x={x} y={y + 2.6} textAnchor="middle" className="num fill-ink-3 text-[7.5px]">{t}</text></g>; })}
        </svg>
        <figcaption className="absolute inset-x-0 bottom-0 text-center">
          <span className="figure block text-[3.25rem] leading-[3.25rem] tracking-[-0.035em]">{score === null ? "–" : <Roll n={Math.round(score)} />}</span>
          <span className="mt-0.5 block text-ink-2">{score === null ? "Not scored yet" : <>{BAND[band!][0]}{grade && <>, grade {grade}</>}</>}</span>
        </figcaption>
      </div>
      {note && <div className="mt-4 text-center text-sm text-ink-2">{note}</div>}
    </figure>
  );
}
