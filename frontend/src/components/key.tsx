/** One very large key, drawn like a road on a map: flat bands a shade lighter than the page, a thin dashed line down the middle. */
export function Key({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 720 900" preserveAspectRatio="xMaxYMax slice" fill="none" className={className}>
      <g stroke="var(--band)" strokeWidth={76}>
        <path d="M584 -200V582" /><circle cx={584} cy={742} r={160} />
        <path d="M584 128H900M584 292H684" />
      </g>
      <g stroke="var(--dash)" strokeWidth={1.5} strokeDasharray="11 14">
        <path d="M584 534V-200" /><circle cx={584} cy={742} r={160} />
        <path d="M632 128H900M632 292H676" />
      </g>
    </svg>
  );
}
