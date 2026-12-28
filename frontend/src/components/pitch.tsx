import { CheckCircleIcon } from "@phosphor-icons/react";

const GAINS = ["Unified inventory of every non-human identity", "Full visibility into what each identity can access", "Least-privilege remediation with approval workflows", "Exposed secrets detection across source code", "Behavioral anomaly detection", "Clear ownership and accountability", "Audit-ready compliance evidence and reporting"];

/** An identity card as people wear them, only that a machine is on the photo. A drawing in fixed colours, the same in light and dark. */
function Badge() {
  return (
    <svg viewBox="0 0 180 214" preserveAspectRatio="xMidYMid meet" aria-hidden className="size-full" style={{ fontFamily: "var(--font-sans)" }}>
      <path d="M81-60h18v78H81z" fill="#0a1633" /><rect x={77} y={13} width={26} height={9} rx={3} fill="#c3cbd9" /><rect x={86} y={19} width={8} height={17} rx={4} fill="#dfe4ec" />
      <rect x={24} y={26} width={132} height={172} rx={13} fill="#fff" /><rect x={76} y={33} width={28} height={6} rx={3} className="fill-[var(--bright)]" /><rect x={86} y={19} width={8} height={18} rx={4} fill="#dfe4ec" />
      <clipPath id="photo"><rect x={42} y={48} width={96} height={78} rx={9} /></clipPath>
      <g clipPath="url(#photo)">
        <path d="M42 48h96v80H42z" fill="#dce9fc" />
        <path d="M50 134c0-16 10-23 24-23h32c14 0 24 7 24 23z" fill="#0a1633" /><path d="M82 100h16v14H82z" fill="#1d3f86" /><circle cx={90} cy={120.5} r={3} fill="#5cc8ff" />
        <path d="M90 55v10" stroke="#0a1633" strokeWidth={2.5} /><circle cx={90} cy={55.5} r={3.5} fill="#0a1633" />
        <rect x={57} y={77} width={66} height={15} rx={5} fill="#1d3f86" /><rect x={62} y={64} width={56} height={41} rx={13} fill="#2f6fe0" />
        <rect x={69} y={73} width={42} height={20} rx={10} fill="#0a1633" /><circle cx={80.5} cy={83} r={3.8} fill="#5cc8ff" /><circle cx={99.5} cy={83} r={3.8} fill="#5cc8ff" />
      </g>
      <circle cx={136} cy={116} r={13} fill="#fff" /><circle cx={136} cy={116} r={10.5} fill="#23824f" /><path d="m131.3 116.2 3.2 3.2 6.2-6.4" fill="none" stroke="#fff" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
      <text x={42} y={147} fontSize={14} fontWeight={600} letterSpacing={-0.2} fill="#0a1633">payments-api</text><text x={42} y={162} fontSize={10.5} fill="#5d6470">Service account</text>
      <path d="M43 171v14M47 171v14M53 171v14M56 171v14M62 171v14M69 171v14M72 171v14M78 171v14M82 171v14M89 171v14M92 171v14M98 171v14M105 171v14M108 171v14M114 171v14M118 171v14M125 171v14M128 171v14M136 171v14" stroke="#0a1633" strokeWidth={1.7} />
    </svg>
  );
}
/** What waits behind the door: the name of the product, the badge of a machine, and seven things the product does. */
export function Pitch() {
  return (
    <aside className="flex flex-col overflow-hidden rounded-[1.375rem] bg-[var(--pale)] text-[var(--on)] max-lg:hidden">
      <div className="flex h-[32%] min-h-52 shrink-0 bg-[var(--strong)]">
        <div className="flex min-w-0 flex-1 flex-col justify-center px-8">
          <h2 className="serif whitespace-nowrap text-[clamp(2rem,2.9vw,3.75rem)] leading-none">NHI Security</h2>
          <p className="mt-3.5 text-balance text-[clamp(0.9375rem,1.15vw,1.375rem)] leading-snug">Discover, govern and protect every machine identity.</p>
        </div>
        <div className="w-[37%] shrink-0 bg-[var(--bright)]"><Badge /></div>
      </div>
      <ul className="flex flex-1 flex-col justify-evenly px-12 py-[clamp(1rem,2.4dvh,2.5rem)] text-[clamp(0.9375rem,1.15vw,1.25rem)] leading-snug">{GAINS.map((t) => <li key={t} className="flex items-center gap-[1.5em]"><CheckCircleIcon aria-hidden className="size-[1.6em] shrink-0" />{t}</li>)}</ul>
    </aside>
  );
}
