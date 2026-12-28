"use client";
import { ArrowFatLinesUpIcon, CopyIcon, DatabaseIcon, DoorOpenIcon, EyeSlashIcon, HourglassMediumIcon, LifebuoyIcon, MapPinIcon, PauseCircleIcon, PowerIcon, SealCheckIcon, ShareNetworkIcon, ShieldCheckIcon, WarningIcon, type Icon } from "@phosphor-icons/react";
import { ArrowDown, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { date, dateTime, int, plural } from "@/lib/format";
import { copyText, useNames } from "@/lib/hooks";
import type { FindingFull } from "@/lib/types";
import { PlatformTile } from "./brand";
import { Command } from "./command";
import { bandOf, usePerson } from "./labels";
import { Button, Count, Input, Panel, Ring, Segmented, Tile } from "./ui";

/* A finding is told in three texts, and one line is one item:
     description        "LABEL: what was seen"       the label turns grey
     risk_explanation   "Tag: what it can lead to"   the first word becomes a heading with its own sign
     remediation        one action per line; a line that starts with "Where:" is the way there
   `code` stands in backticks and **names** in double stars. Lines without a label are shown as they are,
   so text that somebody else's worker wrote is readable too. */
type Line = { head?: string; text: string };
const lines = (s?: string | null) => (s ?? "").split(/\r?\n/).map((l) => l.trim().replace(/^[-•*]\s+/, "")).filter(Boolean);
const TAGS = ["escalation", "data", "access", "outage", "risk", "future", "reach", "logs", "response"];
export const readWrong = (s?: string | null): Line[] => lines(s).map((l) => { const m = /^([^:`*.]{2,32}):\s+(.+)$/.exec(l); return m ? { head: m[1], text: m[2] } : { text: l }; });
export const readWhy = (s?: string | null): Line[] => lines(s).map((l) => {
  const m = /^([A-Za-z][A-Za-z -]{1,20}):\s+(.+)$/.exec(l) ?? /^([A-Za-z]+)\s+(.+)$/.exec(l);
  if (!m || (!l.startsWith(`${m[1]}:`) && !TAGS.includes(m[1].toLowerCase()))) return { text: l };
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

/** The way there, as the path a person clicks on the platform: IAM, Users, svc-terraform. */
function Trail({ where }: { where: string }) {
  const stops = where.split(/\s*(?:→|->|›|»)\s*/).filter(Boolean);
  return (
    <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1.5 border-b bg-soft px-5 py-3 text-sm text-ink-2"><MapPinIcon aria-hidden className="mr-1 size-4 shrink-0 text-ink-3" /><span className="sr-only">Where: </span>
      {stops.map((x, i) => <span key={i} className="flex min-w-0 items-center gap-1.5">{i > 0 && <ChevronRight aria-hidden className="size-3.5 shrink-0 text-ink-3" />}<span className={cn("min-w-0 [overflow-wrap:anywhere]", i === stops.length - 1 && "text-ink")}><Rich tone="plain">{x}</Rich></span></span>)}
    </p>
  );
}
const Stop = ({ face, label, name, line, href, bad }: { face: React.ReactNode; label: string; name: string; line?: string | null; href?: string; bad?: boolean }) => (
  <li className={cn("relative flex min-w-0 flex-1 items-center gap-3 rounded-lg border px-4 py-3.5", bad ? "border-bad/35 bg-bad-soft" : "bg-surface")}>
    {face}
    <span className="min-w-0 flex-1"><span className={cn("block text-xs", bad ? "text-bad-ink" : "text-ink-3")}>{label}</span>{href ? <Link href={href} title={name} className="line-clamp-2 font-medium [overflow-wrap:anywhere] hover:underline">{name}</Link> : <span title={name} className="line-clamp-2 font-medium [overflow-wrap:anywhere]">{name}</span>}{line && <span className="block truncate text-sm text-ink-2" title={line}>{line}</span>}</span>
  </li>
);
const Arrow = ({ down }: { down?: boolean }) => <li aria-hidden className={cn("grid shrink-0 place-items-center self-center text-ink-3", !down && "lg:rotate-[-90deg]")}><ArrowDown className="size-4" /></li>;
/** Who it is about, what is wrong with it, and what that puts at risk: read from one side to the other. */
export function Chain({ f, down }: { f: FindingFull; down?: boolean }) {
  const n = useNames(), more = Math.max(f.affected_count, f.affected_subjects.length), first = f.affected_subjects[0];
  return (
    <ol aria-label="How it hangs together" className={cn("flex flex-col gap-1.5", !down && "lg:flex-row lg:items-stretch")}>
      <Stop face={<PlatformTile name={f.platform} type={f.type} />} label={f.subject_type === "person" ? "Person" : n.kind(f.subject_type)} name={f.subject_name} line={f.owner_team ? `Owned by ${f.owner_team}` : "Nobody owns it"} href={`/records/${f.subject_id}`} />
      <Arrow down={down} />
      <Stop bad face={<span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-md bg-[#c62f1b] text-white dark:bg-[#b63a26]"><WarningIcon weight="bold" className="size-[18px]" /></span>} label="Problem" name={f.rule_name} line={f.detail} href={`/guardrails/${f.rule_id}`} />
      <Arrow down={down} />
      {first ? <Stop face={<PlatformTile name={first.platform} type={first.type} />} label="Acts through it" name={first.name} line={more > 1 ? `and ${plural(more - 1, "other")}` : n.kind(first.type)} href={`/records/${first.id}`} /> : <Stop face={<PlatformTile name={f.platform} />} label="At risk" name={f.connection_name} line={n.platform(f.platform)} href={`/integrations/${f.connection_id}`} />}
    </ol>
  );
}
const TOKEN = /^(?:`[^`]+`|\*\*[^*]+\*\*(?: \([^)]*\))?|[\w@:./*+$-]+(?: \([^)]*\))?)$/;
/** Reads an enumeration out of a sentence: "Can hand 5 roles to compute: a, b, c" is a sentence and three things. */
export function readList(text: string): { lead: string; items: string[] } {
  const at = text.search(/:\s/), tries: [string, string][] = [["", text], ...(at > 0 ? [[text.slice(0, at), text.slice(at + 1)] as [string, string]] : [])];
  for (const [lead, rest] of tries) {
    const items = rest.trim().replace(/\.$/, "").replace(/,?\s+and\s+(?=\S+$)/, ", ").split(/,\s*/).filter(Boolean);
    if (items.length > 2 && items.every((x) => TOKEN.test(x))) return { lead: lead.trim(), items };
  }
  return { lead: text, items: [] };
}
/** Many names at once: a few are shown, the rest opens in place, and a very long list can be searched. */
function Names({ items, label }: { items: string[]; label: string }) {
  const [all, setAll] = useState(false), [find, setFind] = useState(""), few = 6, many = items.length > 24, word = find.trim().toLowerCase(), hits = all ? items.filter((x) => flat(x).toLowerCase().includes(word)) : items.slice(0, few);
  return (
    <div className="group/n">
      {all && many && <Input aria-label={`Search in ${label}`} placeholder={`Search ${int(items.length)}`} value={find} onChange={(e) => setFind(e.target.value)} className="mb-2.5 h-9 max-w-72" />}
      <ul className={cn("flex flex-wrap gap-1.5", all && many && "max-h-64 overflow-y-auto pr-1")} aria-label={label}>{hits.map((x, i) => { const code = x.startsWith("`"); return <li key={i} className={cn("max-w-full rounded-[6px] border bg-surface px-2 py-[3px] text-sm wrap-anywhere", code && "font-mono text-[0.78rem]", x.startsWith("**") && "font-medium")}>{flat(x)}</li>; })}{all && !hits.length && <li className="text-sm text-ink-2">Nothing matches</li>}</ul>
      <p className={cn("mt-2 flex gap-1 empty:hidden", items.length <= few && "hidden")}><Button size="sm" look="quiet" className="-ml-2.5" aria-expanded={all} onClick={() => { setAll(!all); setFind(""); }}>{all ? "Show fewer" : `Show all ${int(items.length)}`}</Button><Button size="sm" look="quiet" onClick={() => copyText(items.map(flat).join("\n"), "Copied, one in a line")}><CopyIcon />Copy the list</Button></p>
    </div>
  );
}
/** What was seen, one fact in a row: what it is about, how many, and the things themselves. Text of another worker without labels is shown as sentences. */
export function Facts({ f, className }: { f: FindingFull; className?: string }) {
  const wrong = readWrong(f.description || f.detail), [all, setAll] = useState(false), few = 6, shown = all || wrong.length <= few + 1 ? wrong : wrong.slice(0, few);
  if (!wrong.length) return <p className={cn("text-ink-2", className)}>Nothing more was recorded about it.</p>;
  return (
    <div className={className}>
      <dl className="divide-y">{shown.map((l, i) => { const { lead, items } = readList(l.text); return (
        <div key={i} className={cn("grid gap-x-6 gap-y-1 py-3.5 first:pt-0 last:pb-0", l.head && "sm:grid-cols-[8rem_minmax(0,1fr)] sm:gap-x-4 2xl:grid-cols-[9.5rem_minmax(0,1fr)]")}>{l.head ? <dt className="flex items-start gap-2 text-ink-2"><span className="min-w-0 wrap-anywhere">{l.head}</span>{items.length > 0 && <Count n={items.length} />}</dt> : <dt className="sr-only">Seen</dt>}
          <dd className="min-w-0 leading-[1.7]">{lead && <p className={cn("wrap-anywhere", items.length > 0 && "mb-2")}><Rich tone="plain">{lead}</Rich></p>}{items.length > 0 && <Names items={items} label={l.head ?? "What was seen"} />}</dd></div>); })}</dl>
      {shown.length < wrong.length || all ? <Button size="sm" look="quiet" className="-ml-2.5 mt-3" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer facts" : `Show all ${wrong.length} facts`}</Button> : null}
    </div>
  );
}
export const factsOf = (f: FindingFull) => readWrong(f.description || f.detail).length;
const HARM: Record<string, [icon: Icon, hue: number]> = { escalation: [ArrowFatLinesUpIcon, 25], access: [DoorOpenIcon, 25], data: [DatabaseIcon, 300], outage: [PowerIcon, 62], future: [HourglassMediumIcon, 62], reach: [ShareNetworkIcon, 262], logs: [EyeSlashIcon, 232], response: [LifebuoyIcon, 185] };
/** What it can lead to. Each consequence has its own sign. */
export function Harm({ f, one }: { f: FindingFull; one?: boolean }) {
  const why = readWhy(f.risk), [all, setAll] = useState(false), few = 4, shown = all || why.length <= few + 1 ? why : why.slice(0, few);
  if (!why.length) return <p className="text-ink-2">The guardrail says nothing about the consequences.</p>;
  return <><ul className={cn("divide-y", one && "border-t")}>{shown.map((l, i) => { const [icon, hue] = HARM[l.head?.toLowerCase() ?? ""] ?? [WarningIcon, 62]; return <li key={i} className={cn("flex min-w-0 gap-3.5 py-3.5 last:pb-0", !one && "first:pt-0")}><Tile icon={icon} hue={hue} /><div className="min-w-0"><p className="font-medium">{l.head ?? "Risk"}</p><p className="leading-[1.65] text-ink-2 wrap-anywhere"><Rich tone="plain">{l.text}</Rich></p></div></li>; })}</ul>{why.length > few + 1 && <Button size="sm" look="quiet" className="-ml-2.5 mt-3" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${why.length}`}</Button>}</>;
}
/** What to do, in order, or the commands that do it. */
export function Repair({ f, bare, top, end, className }: { f: Pick<FindingFull, "remediation" | "fix" | "steps">; bare?: boolean; /** What stands above the steps. */ top?: React.ReactNode; end?: React.ReactNode; className?: string }) {
  const { actions, where } = readFix(f.remediation || f.fix), cmds = f.steps.filter((s) => s.command), [view, setView] = useState("steps"), commands = view === "commands" && cmds.length > 0, [all, setAll] = useState(false), few = 6, shown = all || actions.length <= few + 1 ? actions : actions.slice(0, few);
  const body = commands ? <ol className="space-y-5 p-5">{cmds.map((s, i) => <li key={i}><p className="font-medium">{s.title}</p>{s.detail && <p className="text-sm text-ink-2">{s.detail}</p>}<Command>{s.command!}</Command></li>)}</ol>
    : actions.length ? <><ol className="p-5">{shown.map((a, i) => <li key={i} className="group/s relative flex gap-4 pb-5 last:pb-0"><span aria-hidden className="absolute bottom-0 left-[13px] top-8 w-px bg-line group-last/s:hidden" /><span aria-hidden className="num grid size-7 shrink-0 place-items-center rounded-full border bg-surface text-sm font-medium">{i + 1}</span><p className="min-w-0 flex-1 pt-0.5 leading-[1.7]"><Rich tone="plain">{a}</Rich></p></li>)}</ol>{actions.length > few + 1 && <p className="-mt-2 px-4 pb-4"><Button size="sm" look="quiet" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer steps" : `Show all ${actions.length} steps`}</Button></p>}</>
    : <p className="p-5 text-ink-2">Nobody has written steps for this yet. A fix can still be made, with steps of your own.</p>;
  const pick = cmds.length > 0 && <Segmented label="How to fix it, as" value={view} onChange={setView} items={[{ key: "steps", label: "Steps" }, { key: "commands", label: "Commands" }]} />;
  if (bare) return <div className="-mx-5 -my-1">{pick && <div className="mb-3 px-5">{pick}</div>}<div className="mx-5 overflow-hidden rounded-lg border">{where && <Trail where={where} />}{body}</div></div>;
  return <Panel title="How to fix it" about={actions.length > 0 && `${plural(actions.length, "step")}, carried out by a person`} actions={pick} body="p-0" className={className}><div className="border-t">{top}{where && <Trail where={where} />}{body}{end}</div></Panel>;
}
const PLAN: Record<string, [at: number, say: string]> = { draft: [0, "Written, not sent for approval yet"], in_review: [1, "Waits for approval"], approved: [2, "Approved, to be carried out"], applied: [3, "Carried out, the next read proves it"], verified: [4, "Proved fixed"], not_fixed: [2, "Carried out, but it is still there"], rejected: [0, "Sent back to the writer"], undone: [0, "Taken back"] };
/** What the fix brings and how far it is, or how the finding ended. */
export function Outcome({ f, className }: { f: FindingFull; className?: string }) {
  const plan = f.plan && PLAN[f.plan.status], person = usePerson();
  if (f.status !== "open") {
    const fixed = f.status === "resolved", held = f.status === "accepted";
    return <div className={cn("flex gap-3.5", className)}><Tile icon={fixed ? SealCheckIcon : held ? ShieldCheckIcon : PauseCircleIcon} hue={fixed ? 145 : 232} className="size-11" /><div className="min-w-0"><p className="text-md font-medium">{fixed ? "Fixed" : held ? "Risk accepted" : "Paused"}</p><p className="text-ink-2">{fixed ? `A complete read showed that it is gone${f.resolved_at ? `, ${dateTime(f.resolved_at)}` : ""}.` : held ? "It does not lower the score any more." : f.suppressed_until ? `It comes back on ${date(f.suppressed_until)}.` : "It comes back when somebody opens it again."}</p>{f.accepted_reason && !fixed && <p className="mt-3 rounded-md bg-soft px-3.5 py-2.5 [overflow-wrap:anywhere]">{f.accepted_reason}</p>}</div></div>;
  }
  return (
    <div className={className}>
      {f.score !== null ? <Gain now={f.score} after={f.score_after} /> : <p className="text-ink-2">It has no score yet. One comes with the next assessment.</p>}
      {plan && f.plan && <Link href={`/plans/${f.plan.id}`} className="group mt-5 block border-t pt-4"><span className="flex items-baseline justify-between gap-3"><span className="font-medium group-hover:underline">Fix #{f.plan.number}</span><span className="num text-sm text-ink-2">{plan[0]} of 4</span></span><span aria-hidden className="mt-2.5 grid grid-cols-4 gap-1">{[0, 1, 2, 3].map((i) => <span key={i} className={cn("h-1.5 rounded-full", i < plan[0] ? (f.plan!.status === "not_fixed" ? "bg-bad" : "bg-good") : "bg-[var(--track)]")} />)}</span><span className={cn("mt-2 block text-sm", f.plan.status === "not_fixed" ? "text-bad-ink" : "text-ink-2")}>{plan[1]}</span></Link>}
      {!plan && <p className="mt-5 border-t pt-4 text-sm text-ink-2">{f.assigned_to ? `Assigned to ${person(f.assigned_to)}. ` : ""}No fix has been started.</p>}
    </div>
  );
}
const Dial = ({ value, label }: { value: number; label: string }) => <span className="shrink-0 text-center"><span className="relative grid size-[4.75rem] place-items-center"><Ring value={value} color={`var(--band-${bandOf(value)})`} className="absolute inset-0 !size-full" /><span className="figure text-xl">{Math.round(value)}</span></span><span className="mt-1.5 block text-sm text-ink-2">{label}</span></span>;

/** The score now, and with the fix. A fix that does not raise it shows one ring. */
export function Gain({ now, after }: { now: number; after?: number | null }) {
  const by = after === null || after === undefined ? 0 : Math.round(after) - Math.round(now);
  return <div className="flex items-center gap-4"><Dial value={now} label="Now" />{by > 0 ? <><span className="flex flex-1 items-center"><span aria-hidden className="h-px flex-1 bg-line-strong" /><span className="num rounded-sm bg-good-soft px-2 py-0.5 text-sm font-medium text-good-ink">+{by}</span><span aria-hidden className="h-px flex-1 bg-line-strong" /></span><Dial value={after!} label="Fixed" /></> : <p className="text-sm text-ink-2">Other findings keep the score where it is.</p>}</div>;
}

/** The same as plain text, for the ticket system of the company. */
export function ticket(f: FindingFull, link: string) {
  const { actions, where } = readFix(f.remediation || f.fix), item = (l: Line) => `- ${l.head ? `${l.head}: ` : ""}${flat(l.text)}`;
  return [f.title, "", `Severity: ${f.severity}`, `Guardrail: ${f.rule_id}, ${f.rule_name}`, `On: ${f.subject_name}, ${f.connection_name}`, "", "What is wrong", ...readWrong(f.description).map(item), "", "Why it matters", ...readWhy(f.risk).map(item), "", "How to fix it", ...actions.map((a, i) => `${i + 1}. ${flat(a)}`), ...(where ? ["", `Where: ${flat(where)}`] : []), "", link].join("\n");
}
