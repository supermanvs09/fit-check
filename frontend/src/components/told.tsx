"use client";
import { CheckIcon, MapPinIcon, QuestionMarkIcon, TerminalWindowIcon, WarningIcon } from "@phosphor-icons/react";
import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import { cn } from "@/lib/cn";
import { plural } from "@/lib/format";
import type { FindingFull } from "@/lib/types";
import { Command } from "./command";

/* A finding is told in three texts, and one line is one item:
     description        "LABEL: what was seen"       the label turns grey
     risk_explanation   "Tag: what it can lead to"   the first word turns into a coloured tag
     remediation        one action per line; a line that starts with "Where:" is the way there
   `code` stands in backticks and **names** in double stars. Lines without a label are shown as they are,
   so text that somebody else's worker wrote is readable too. */
type Line = { head?: string; text: string };
const lines = (s?: string | null) => (s ?? "").split(/\r?\n/).map((l) => l.trim().replace(/^[-•*]\s+/, "")).filter(Boolean);
const TAGS: Record<string, string> = { escalation: "bg-bad-soft text-bad-ink", data: "bg-bad-soft text-bad-ink", access: "bg-wait-soft text-wait-ink", outage: "bg-wait-soft text-wait-ink", risk: "bg-wait-soft text-wait-ink", future: "bg-brand-soft text-brand-ink", reach: "bg-brand-soft text-brand-ink", logs: "bg-sunken text-ink-2", response: "bg-sunken text-ink-2" };
export const readWrong = (s?: string | null): Line[] => lines(s).map((l) => { const m = /^([^:`*.]{2,32}):\s+(.+)$/.exec(l); return m ? { head: m[1], text: m[2] } : { text: l }; });
export const readWhy = (s?: string | null): Line[] => lines(s).map((l) => {
  const m = /^([A-Za-z][A-Za-z -]{1,20}):\s+(.+)$/.exec(l) ?? /^([A-Za-z]+)\s+(.+)$/.exec(l);
  if (!m || (!l.startsWith(`${m[1]}:`) && !TAGS[m[1].toLowerCase()])) return { text: l };
  return { head: m[1], text: m[2].replace(/^./, (x) => x.toUpperCase()) };
});
export function readFix(s?: string | null) {
  const all = lines(s), at = all.find((l) => /^\**where:?\**:?\s/i.test(l));
  return { actions: all.filter((l) => l !== at).map((l) => l.replace(/^\d+[.)]\s+/, "")), where: at?.replace(/^\**where:?\**:?\s+/i, "") };
}

/** Text with `code` and **names** in it. */
export function Rich({ children, tone = "bad" }: { children: string; tone?: "bad" | "good" | "plain" }) {
  return children.split(/(`[^`]+`|\*\*[^*]+\*\*)/).map((p, i) => p.startsWith("`") && p.length > 2
    ? <code key={i} className={cn("rounded-[4px] px-1.5 py-[2px] text-[0.8125rem] [overflow-wrap:anywhere] [box-decoration-break:clone]", tone === "bad" ? "bg-bad-soft text-bad-ink" : tone === "good" ? "bg-good-soft text-good-ink" : "bg-sunken")}>{p.slice(1, -1)}</code>
    : p.startsWith("**") && p.length > 4 ? <b key={i} className="font-semibold [overflow-wrap:anywhere]">{p.slice(2, -2)}</b> : p);
}
export const flat = (s: string) => s.replace(/`([^`]+)`|\*\*([^*]+)\*\*/g, "$1$2");

function Part({ sign, tone, title, more, children, wide, last }: { sign: React.ReactNode; tone: string; title: string; more?: React.ReactNode; children: React.ReactNode; wide?: boolean; last?: boolean }) {
  return (
    <section className={cn("min-w-0 p-5", !last && "border-b", wide && "md:grid md:grid-cols-[12.5rem_minmax(0,1fr)] md:gap-x-6 xl:block xl:border-b-0 xl:p-6", wide && !last && "xl:border-r")}>
      <div className={cn("mb-4 flex items-center gap-2.5", wide && "md:mb-0 md:block md:space-y-2.5 xl:mb-5 xl:flex xl:space-y-0")}>
        <span aria-hidden className={cn("grid size-7 shrink-0 place-items-center rounded-md text-white [&_svg]:size-4", tone)}>{sign}</span>
        <div className="min-w-0 flex-1 xl:flex xl:items-center xl:justify-between xl:gap-3"><h3 className="text-md">{title}</h3>{more && <p className="text-sm text-ink-2">{more}</p>}</div>
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}
/** What is wrong, why it matters, how to fix it. Side by side on a wide page, one below the other in a drawer. */
export function Told({ f, wide, foot }: { f: Pick<FindingFull, "description" | "risk" | "remediation" | "fix" | "steps">; wide?: boolean; foot?: React.ReactNode }) {
  const wrong = readWrong(f.description), why = readWhy(f.risk), { actions, where } = readFix(f.remediation || f.fix), [show, setShow] = useState(false), id = useId(), cmds = f.steps.filter((s) => s.command);
  return (
    <div className={cn("overflow-hidden rounded-lg border bg-surface", wide && "panel xl:grid xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_minmax(0,1.1fr)]")}>
      <Part wide={wide} sign={<WarningIcon weight="bold" />} tone="bg-[#c62f1b] dark:bg-[#b63a26]" title="What is wrong">
        <dl className="space-y-4">{wrong.map((l, i) => <div key={i}>{l.head && <dt className="mb-1 text-sm text-ink-3">{l.head}</dt>}<dd className="leading-[1.7]"><Rich>{l.text}</Rich></dd></div>)}</dl>
      </Part>
      <Part wide={wide} sign={<QuestionMarkIcon weight="bold" />} tone="bg-[#a86400]" title="Why it matters">
        <ul className="space-y-4">{why.map((l, i) => <li key={i}>{l.head && <span className={cn("mb-1.5 inline-flex rounded-sm px-1.5 py-0.5 text-xs font-medium", TAGS[l.head.toLowerCase()] ?? "bg-sunken text-ink-2")}>{l.head}</span>}<p className="leading-[1.7]"><Rich>{l.text}</Rich></p></li>)}</ul>
      </Part>
      <Part wide={wide} last sign={<CheckIcon weight="bold" />} tone="bg-[#17804a]" title="How to fix it" more={actions.length > 1 ? plural(actions.length, "action") : undefined}>
        {actions.length === 1 ? <p className="rounded-md border border-line/70 bg-soft px-3.5 py-3 leading-[1.7]"><Rich tone="good">{actions[0]}</Rich></p>
          : <ol className="space-y-3.5">{actions.map((a, i) => <li key={i} className="flex gap-3"><span aria-hidden className="num mt-px grid size-6 shrink-0 place-items-center rounded-full bg-good-soft text-sm font-medium text-good-ink">{i + 1}</span><p className="min-w-0 flex-1 leading-[1.7]"><Rich tone="good">{a}</Rich></p></li>)}</ol>}
        {where && <p className="mt-4 flex gap-2.5 rounded-md border border-line/70 bg-soft px-3.5 py-3 text-sm leading-relaxed text-ink-2"><MapPinIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-ink-3" /><span className="min-w-0"><span className="sr-only">Where: </span><Rich tone="plain">{where}</Rich></span></p>}
        {cmds.length > 0 && <div className="mt-4"><button type="button" aria-expanded={show} aria-controls={id} onClick={() => setShow(!show)} className="inline-flex min-h-8 items-center gap-2 text-sm text-ink-2 hover:text-ink"><TerminalWindowIcon aria-hidden className="size-4" />{show ? "Hide the commands" : "Show the commands"}<ChevronDown aria-hidden className={cn("size-3.5 transition-transform", show && "rotate-180")} /></button>
          {show && <div id={id} className="mt-1 space-y-3">{cmds.map((s, i) => <div key={i}><p className="text-sm text-ink-2">{s.title}</p><Command>{s.command!}</Command></div>)}</div>}</div>}
        {foot && <div className="mt-5 flex flex-wrap gap-2">{foot}</div>}
      </Part>
    </div>
  );
}

/** The same as plain text, for the ticket system of the company. */
export function ticket(f: FindingFull, link: string) {
  const { actions, where } = readFix(f.remediation || f.fix), item = (l: Line) => `- ${l.head ? `${l.head}: ` : ""}${flat(l.text)}`;
  return [f.title, "", `Severity: ${f.severity}`, `Control: ${f.rule_id}, ${f.rule_name}`, `On: ${f.subject_name}, ${f.connection_name}`, "", "What is wrong", ...readWrong(f.description).map(item), "", "Why it matters", ...readWhy(f.risk).map(item), "", "How to fix it", ...actions.map((a, i) => `${i + 1}. ${flat(a)}`), ...(where ? ["", `Where: ${flat(where)}`] : []), "", link].join("\n");
}
