import { cn } from "@/lib/cn";
import { PlatformMark } from "./brand";

/* The drawing beside the sign-in: one key for every platform, on a rack. Flat colours and one ink line, drawn by hand in a 100 × 250 box per key. */
const HEADS = {
  round: "M50 44a42 42 0 1 1 0 84a42 42 0 1 1 0-84Z",
  square: "M28 44H72Q92 44 92 64V108Q92 128 72 128H28Q8 128 8 108V64Q8 44 28 44Z",
  hex: "M42 45Q50 41 58 45L84 60Q92 65 92 74V98Q92 107 84 112L58 127Q50 131 42 127L16 112Q8 107 8 98V74Q8 65 16 60Z",
  shield: "M50 42Q68 54 88 54Q94 100 60 126Q50 133 40 126Q6 100 12 54Q32 54 50 42Z",
  wide: "M24 46H76Q90 46 93 60L95 84Q96 108 76 117L62 128H38L24 117Q4 108 5 84L7 60Q10 46 24 46Z",
  clover: "M50 40a25 25 0 0 1 24 32a27 27 0 1 1-13 50q-11 9-22 0a27 27 0 1 1-13-50a25 25 0 0 1 24-32Z",
} as const;
const BLADES = {
  saw: "M39 136H61V152L69 160L61 168L70 177L61 186L68 194L61 202V222L50 236L39 222Z",
  notch: "M39 136H61V160H72V171H61V180H72V191H61V200H68V211H61V223L50 236L39 223Z",
  bit: "M42 136H58V188H80V200H70V209H80V222H58V230Q50 238 42 230Z",
  twin: "M39 136H61V156L69 164L61 172V182L69 190L61 198V222L50 236L39 222V198L31 190L39 182V172L31 164L39 156Z",
} as const;
type Metal = "white" | "sky" | "blue" | "brass";
const METAL: Record<Metal, [face: string, side: string]> = { white: ["#f5f7f8", "#cdd6dc"], sky: ["#2cb8ee", "#0b8fc4"], blue: ["#2a7fd0", "#1a5c9e"], brass: ["#f3bd4e", "#cf9427"] };
const KEYS: [platform: string, head: keyof typeof HEADS, blade: keyof typeof BLADES, metal: Metal, lean: number][] = [
  ["aws", "wide", "twin", "brass", -3], ["entra", "round", "saw", "white", 2], ["kubernetes", "hex", "notch", "sky", -1], ["github", "clover", "bit", "white", 3], ["okta", "square", "saw", "blue", -2], ["vault", "shield", "notch", "white", 2],
  ["jenkins", "square", "notch", "white", 2], ["postgres", "shield", "saw", "sky", -2], ["kong", "round", "bit", "brass", 1], ["kafka", "hex", "twin", "white", -3], ["rabbitmq", "clover", "bit", "blue", 2], ["ping", "wide", "saw", "white", -1],
];
const INK = "#0b1722";

function Key({ at }: { at: number }) {
  const [platform, head, blade, metal, lean] = KEYS[at], [face, side] = METAL[metal];
  return (
    <div className="key relative" style={{ "--lean": `${lean}deg`, "--turn": `${at * 45}ms` } as React.CSSProperties}>
      <svg viewBox="0 0 100 250" className="block w-full overflow-visible" aria-hidden>
        <g className="key-swing" stroke={INK} strokeWidth={3.2} strokeLinejoin="round" strokeLinecap="round">
          <path d={BLADES[blade]} fill={side} />
          <path d="M46.5 141V218" stroke={face} strokeWidth={6} fill="none" />
          <rect x={33} y={125} width={34} height={13} rx={4} fill={face} />
          <path d={HEADS[head]} fill={side} />
          <path d={HEADS[head]} fill={face} stroke="none" transform="translate(50 84) scale(.88) translate(-50 -86)" />
          <circle cx={50} cy={91} r={29} fill="#fff" />
          <circle cx={50} cy={55} r={5.5} fill={INK} stroke="none" />
          <circle cx={50} cy={36} r={18} fill="none" strokeWidth={9} />
          <circle cx={50} cy={36} r={18} fill="none" stroke="#dfe6ea" strokeWidth={3.6} />
          <foreignObject x={32} y={73} width={36} height={36}><PlatformMark name={platform} className="size-9 text-[#111318]" /></foreignObject>
        </g>
        <path d="M50 4V17Q50 23 56 23" fill="none" stroke={INK} strokeWidth={10} strokeLinecap="round" /><path d="M50 4V17Q50 23 56 23" fill="none" stroke="#f5f7f8" strokeWidth={4.6} strokeLinecap="round" />
      </svg>
    </div>
  );
}
/** One rail with six keys. */
export const Rail = ({ from }: { from: number }) => (
  <div className="relative">
    <div aria-hidden className="absolute inset-x-[-50vw] top-0 h-3.5 -translate-y-1/2 rounded-full bg-[var(--rail)]" />
    <div className="grid grid-cols-6 gap-x-[1.5%]">{[0, 1, 2, 3, 4, 5].map((i) => <Key key={i} at={from + i} />)}</div>
  </div>
);
export const Rack = ({ className }: { className?: string }) => <div role="img" aria-label="A rack with one key for each platform: AWS, Microsoft Entra ID, Kubernetes, GitHub, Okta, Vault, Jenkins, PostgreSQL, Kong, Kafka, RabbitMQ and Ping Identity" className={cn("space-y-[4%]", className)}><Rail from={0} /><Rail from={6} /></div>;
