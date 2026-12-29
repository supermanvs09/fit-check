"use client";
import { AlertTriangle, CheckCircle2, CircleDashed, Clock, Eye, FlaskConical, Hand, OctagonAlert, ShieldCheck, ShieldOff, Undo2, UserRound, XCircle } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/cn";
import { human } from "@/lib/format";
import { useGet, useNames } from "@/lib/hooks";
import type { Band, Person, Plan, Sev } from "@/lib/types";
import { PlatformTile } from "./brand";
import { Avatar, Badge, hueOf, Ring, Tag, Tip, type Tone } from "./ui";

export const SEVS: Sev[] = ["critical", "high", "medium", "low"];
export const BANDS: Band[] = ["healthy", "fair", "poor", "critical"];
export const BAND: Record<Band, [name: string, about: string]> = { healthy: ["Healthy", "80 to 100"], fair: ["Fair", "60 to 79"], poor: ["Poor", "40 to 59"], critical: ["Critical", "Below 40"] };
export const bandOf = (score: number): Band => (score >= 80 ? "healthy" : score >= 60 ? "fair" : score >= 40 ? "poor" : "critical");

/** How bad: four small bars that fill up, and the word. */
export function Severity({ value, bare, className }: { value: string; bare?: boolean; className?: string }) {
  const n = { critical: 4, high: 3, medium: 2, low: 1 }[value] ?? 0;
  return (
    <span className={cn("inline-flex items-center gap-2 whitespace-nowrap", value === "critical" && "font-medium", className)}>
      <svg viewBox="0 0 15 12" aria-hidden className="h-3 w-[15px] shrink-0">{[0, 1, 2, 3].map((i) => <rect key={i} x={i * 4} y={9 - i * 2.6} width="3" height={3 + i * 2.6} rx="1" fill={i < n ? `var(--sev-${value})` : "var(--track)"} />)}</svg>
      <span className={bare ? "sr-only" : ""}>{human(value)}</span>
    </span>
  );
}
/** A score out of 100 with how full it is, in the colour of its band. */
export function Score({ value, big, className }: { value: number | null | undefined; big?: boolean; className?: string }) {
  if (value === null || value === undefined) return <span className="text-ink-3" title="Not scored">–</span>;
  const b = bandOf(value);
  return <span title={`${BAND[b][0]}: ${BAND[b][1].toLowerCase()}`} className={cn("inline-flex items-center gap-2 align-middle", className)}><Ring value={value} color={`var(--band-${b})`} className={big ? "size-6" : ""} /><span className="num">{Math.round(value)}</span><span className="sr-only">{BAND[b][0]}</span></span>;
}
export const BandBadge = ({ value }: { value: Band }) => <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><span aria-hidden className="size-2 rounded-full" style={{ background: `var(--band-${value})` }} />{BAND[value][0]}</span>;

/** One table for the states of everything: findings, alerts, plans, connections, credentials. Yellow means a person has the next move. */
export const STATUS: Record<string, [string, Tone, typeof Clock]> = {
  open: ["Open", "neutral", CircleDashed], acknowledged: ["Seen", "brand", Eye], closed: ["Closed", "neutral", CheckCircle2], resolved: ["Fixed", "good", CheckCircle2], accepted: ["Risk accepted", "neutral", ShieldCheck], paused: ["Paused", "neutral", Clock], suppressed: ["Paused", "neutral", Clock],
  draft: ["Draft", "neutral", CircleDashed], in_review: ["To approve", "wait", Hand], approved: ["To carry out", "wait", Hand], applied: ["Waiting for proof", "brand", Clock], verified: ["Proved fixed", "good", CheckCircle2], not_fixed: ["Still there", "bad", XCircle], rejected: ["Sent back", "neutral", XCircle], cancelled: ["Cancelled", "neutral", XCircle], undone: ["Taken back", "neutral", Undo2], fixing: ["Being carried out", "brand", Clock], undoing: ["Being taken back", "brand", Clock], stopped: ["Stopped", "bad", XCircle], done: ["Done", "good", CheckCircle2],
  connected: ["Connected", "good", CheckCircle2], active: ["Active", "good", CheckCircle2], suspended: ["Paused", "neutral", Clock], pending: ["First read to come", "neutral", Clock], degraded: ["Partly read", "wait", AlertTriangle], auth_failed: ["Sign-in refused", "bad", AlertTriangle], unreachable: ["Not reachable", "bad", AlertTriangle], error: ["Failed", "bad", AlertTriangle], disabled: ["Switched off", "neutral", ShieldOff],
  queued: ["Queued", "brand", Clock], running: ["Reading now", "brand", Clock], succeeded: ["Complete", "good", CheckCircle2], completed: ["Complete", "good", CheckCircle2], partial: ["Partly", "wait", AlertTriangle], failed: ["Failed", "bad", XCircle],
  expired: ["Expired", "bad", XCircle], revoked: ["Revoked", "neutral", ShieldOff], deleted: ["Deleted", "neutral", XCircle], inactive: ["Inactive", "neutral", ShieldOff], unknown: ["Not known", "neutral", CircleDashed],
  ready: ["Learned", "good", CheckCircle2], learning: ["Still learning", "brand", Clock], trial: ["On trial", "wait", FlaskConical], stale: ["Quiet lately", "neutral", Clock], new: ["To look at", "wait", Hand], expected: ["Expected", "neutral", CheckCircle2], suspicious: ["Suspicious", "bad", OctagonAlert],
  contained: ["Contained", "brand", ShieldCheck], real: ["Real secret", "bad", OctagonAlert], confirmed: ["Real secret", "bad", OctagonAlert], false_alarm: ["False alarm", "neutral", XCircle], fixed: ["Fixed", "good", CheckCircle2], invited: ["Invited", "brand", Clock],
};
export function Status({ value, label }: { value: string; label?: string }) {
  const [text, tone, Icon] = STATUS[value] ?? [human(value), "neutral" as Tone, CircleDashed];
  return <Badge tone={tone}><Icon aria-hidden />{label ?? text}</Badge>;
}

/** Where a fix is. One that this service carries out by itself has states of its own. */
export function PlanStatus({ p }: { p: Pick<Plan, "status" | "way" | "run"> }) {
  const on = p.run?.status === "queued" || p.run?.status === "running", broken = p.run?.status === "failed" && (p.status === "approved" || p.run.kind === "undo");
  return <Status value={p.way !== "one_click" ? p.status : on ? (p.run!.kind === "undo" ? "undoing" : "fixing") : broken ? "stopped" : p.status} />;
}

/** The colour of a platform's group, so that a type tag says at a glance where a thing lives. */
const HUE: Record<string, number> = { cloud: 62, directory: 262, workload: 220, delivery: 340, data: 165 };
export function TypeTag({ type, platform }: { type?: string | null; platform: string }) {
  const n = useNames();
  return type ? <Tag hue={HUE[n.of(platform)?.group ?? ""] ?? 232}>{n.type(type)}</Tag> : null;
}
/** What stands for a thing: the platform's own mark, or for a person their letters with the mark beside it. */
export function Face({ platform, type, person, name, className }: { platform: string; type?: string | null; person?: boolean; name: string; className?: string }) {
  if (!person) return <PlatformTile name={platform} type={type} className={className} />;
  return <span className="relative shrink-0"><Avatar name={name} className={cn("size-9", className)} /><PlatformTile name={platform} className="absolute -bottom-1 -right-1.5 size-[18px] rounded-[5px] shadow-none" /></span>;
}
/** A thing in a list: face, name that opens it, and one line about where it is. */
export function Thing({ id, name, platform, type, person, line, className, slim }: { id?: string | null; name: string; platform: string; type?: string | null; person?: boolean; line?: React.ReactNode; className?: string; slim?: boolean }) {
  const w = slim ? "max-w-[15rem]" : "max-w-[26rem]";
  return (
    <div className={cn("flex min-w-0 items-center gap-3", className)}>
      <Face platform={platform} type={type} person={person} name={name} />
      <div className="min-w-0">
        {id ? <Link href={`/records/${id}`} className={cn("block truncate font-medium hover:underline", w)} title={name}>{name}</Link> : <span className={cn("block truncate font-medium", w)} title={name}>{name}</span>}
        {line && <div title={typeof line === "string" ? line : undefined} className={cn("truncate text-sm text-ink-2", w)}>{line}</div>}
      </div>
    </div>
  );
}
/** A team on a pale square: people are round, teams are square, the things they own carry a mark. */
export const Team = ({ name, letters = 1, className }: { name: string; letters?: number; className?: string }) => <span aria-hidden className={cn("face tag grid size-6 shrink-0 place-items-center rounded-[6px] text-[11px] font-semibold", className)} style={{ "--h": hueOf(name) } as React.CSSProperties}>{name.trim().split(/\s+/).slice(0, letters).map((w) => w[0]).join("").toUpperCase()}</span>;
export function Owner({ team, contact }: { team: string | null | undefined; contact?: string | null }) {
  if (!team && !contact) return <span className="inline-flex items-center gap-2 text-ink-3"><span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-[6px] border border-dashed border-line-strong"><UserRound className="size-3" /></span>Nobody</span>;
  const name = team ?? contact!, body = <span tabIndex={contact ? 0 : undefined} className="inline-flex min-w-0 max-w-full items-center gap-2 align-middle"><Team name={name} /><span className="truncate">{name}</span></span>;
  return contact ? <Tip text={contact}>{body}</Tip> : body;
}
export const ROLE: Record<string, [string, string]> = { admin: ["Administrator", "Can do everything, including connections, users and exposed secrets."], operator: ["Operator", "Approves fixes, changes guardrails and trusted accounts, reads the whole audit log."], analyst: ["Analyst", "Works on findings, writes plans, starts reads and assessments."], viewer: ["Viewer", "Sees everything and downloads reports, changes nothing."] };
export const VERDICT: Record<string, string> = { compromised: "Somebody got in", misuse: "Misused from inside", harmless: "Harmless" };
/** ines.duarte@company.example is read as Ines Duarte; the full address stays in the tooltip. */
export const spoken = (who: string) => who.replace(/@.*$/, "").split(who.includes("@") ? /[._-]+/ : /^$/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");
/** A person by name, with their face. */
export function usePerson() {
  const list = useGet<Person[]>("/people", undefined, { stale: 60_000 }).data;
  return (email?: string | null) => (email ? list?.find((p) => p.email === email)?.full_name || (email === "schedule" ? "The schedule" : spoken(email)) : "Nobody");
}
export function Who({ value, none = "Nobody", bare }: { value?: string | null; none?: string; bare?: boolean }) {
  const name = usePerson();
  if (!value) return <span className="text-ink-3">{none}</span>;
  return <span title={value} className={bare ? "whitespace-nowrap" : "inline-flex min-w-0 max-w-full items-center gap-2 whitespace-nowrap align-middle"}>{!bare && <Avatar name={name(value)} className="size-6" />}<span className="truncate">{name(value)}</span></span>;
}
