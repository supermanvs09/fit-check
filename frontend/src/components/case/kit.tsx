"use client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { createContext, useContext } from "react";
import { api, type ApiError, type Query } from "@/lib/api";
import { cn } from "@/lib/cn";
import { int } from "@/lib/format";
import type { Sev } from "@/lib/types";
import { KindMark } from "../brand";
import type { Tone } from "../ui";

/* ---- what the server says ------------------------------------------------------------------- */
export type CaseItem = { id: string; name: string; created_at: string | null; events: number; files: number; verdict: string | null; ran_at: string | null };
export type CaseList = { cases: CaseItem[]; /** The tables are there. */ tables: boolean; /** Logs can be added and analysed. */ service: boolean; /** Decisions about findings can be kept. */ review: boolean };
export type Count = { v: string; n: number; name?: string };
export type Summary = {
  events: number; kept_events?: number; errors: number; first: string; last: string; days_total: number; gap_days: string[]; distinct_actors: number; identities?: number; accounts: Count[]; regions: Count[];
  top_actors: Count[]; top_ips: Count[]; top_event_sources: Count[]; top_errors: Count[]; files: { status: string; n: number }[]; pruned: boolean; pending_uploads: number;
};
export type Step = { finding_id: number; severity: Sev; summary: string; tactic: string; time: string; title: string; events?: number };
export type Story = {
  id: number; title: string; severity: Sev; label: string; first: string; last: string; actors: string[]; ips: string[]; origins: string[]; tactics: string[]; steps: Step[];
  assessment?: { verdict?: string; score?: number; reasons?: (string | { text?: string })[] }; business_impact?: { level?: string; items?: { impact?: string; text?: string }[] };
};
export type Analysis = {
  verdict: string; reasons: string[]; ran_at: string; seconds: number | null; events_analyzed: number; counts: Record<string, number>; cleared: number; stories: Story[]; assessment_counts?: Record<string, number>;
  identity_risk?: { identity: string; total: number; rules: number; stories: number; flagged: boolean }[]; stale: boolean; review_pending: boolean; outdated?: boolean; needs_new_files?: boolean; pending_uploads: number; pruned: boolean;
  coverage: { level: string; notes: { text: string }[]; blind_spots: string[]; categories: Record<string, number>; integrity: { digests?: number; verified?: number; modified?: number; listed_missing?: number; signatures?: string }; sources: { trail: number; event_history: number; export: number } };
};
export type Finding = {
  id: string; title: string; severity: Sev | "info"; confidence: string; summary: string; actor: string; target: string | null; tactic: string; technique: string | null; rule_id: string; first: string; last: string; count: number; attempted: boolean; story_id: number | null;
  cleared: { note: string; by: string; at: string | null } | null;
};
export type FindingFull = Finding & { description: string; remediation: string; cli?: string; origin: string; ips: string[]; keys: string[]; source: string; details: unknown; evidence_total: number; evidence_events: Ev[]; credential_chain?: { method: string; identity: string; key?: string; ip?: string; time: string }[] };
export type Ev = { event_id: string; event_time: string; actor: string; session_name: string | null; event_name: string; event_source: string; source_ip: string | null; aws_region: string | null; error_code: string | null; account: string | null; access_key: string | null; write: boolean };
export type Actor = { actor: string; nature: string; kind: string; ui_type: string | null; events: number; errors: number; ips: number; keys: number; findings: number; max_severity: Sev | null; origin: string; origin_known: boolean; first: string; last: string };
export type Values = { field: string; values: { value: string; count: number }[] };
export type Job = { state: "idle" | "running" | "done" | "error"; pct?: number; stage?: string; stage_no?: number; stages?: string[]; elapsed?: number; started?: number; done?: number; total?: number; reading?: boolean; read_events?: number | null; read?: { errors?: number }; verdict?: string; error?: string };

/* ---- the open case ------------------------------------------------------------------------- */
export const TABS = ["overview", "incidents", "findings", "identities", "events", "files", "upload"] as const;
export type Tab = (typeof TABS)[number];
export type Filters = Record<string, string>;
type Nav = {
  id: string; name: string; tab: Tab; filters: Filters; job: Job | null; /** Somebody who may, and a service that can. */ can: boolean; /** The assessment service is connected. */ service: boolean; mayReview: boolean; pending: boolean; waiting: number; again: boolean; starting: boolean;
  go: (tab: Tab, more?: Filters) => void; patch: (v: Record<string, string | undefined>) => void; /** Narrows the list of events, or opens it narrowed. */ narrow: (v: Record<string, string | undefined>) => void; finding: (id: string) => void; event: (id: string) => void; run: () => Promise<boolean>;
};
export const CaseContext = createContext<Nav | null>(null);
export const useCase = () => useContext(CaseContext)!;
/** One answer about the open case. The last one stays while the next page of the same list loads, but never the answer about another case. */
export function useCaseGet<T>(path: string | null, query: Query = {}) {
  const { id } = useCase(), at = `/assessment/cases/${id}${path ?? ""}`;
  return useQuery<T, ApiError>({ queryKey: [at, query], queryFn: ({ signal }) => api.get<T>(at, query, signal), enabled: path !== null, staleTime: 30_000, placeholderData: (old, q) => (q?.queryKey[0] === at ? keepPreviousData(old) : undefined) });
}

/* ---- words --------------------------------------------------------------------------------- */
const clock = (o: Intl.DateTimeFormatOptions) => { const f = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...o }); return (v?: string | number | null) => { const d = v === null || v === undefined || v === "" ? null : new Date(v); return d && !Number.isNaN(+d) ? f.format(d) : "–"; }; };
/** Logs are read in UTC, the same for everybody who works on the case. */
export const utc = clock({ day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }), utcFull = clock({ day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" }), utcRow = clock({ day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" }), utcDay = clock({ day: "numeric", month: "short" }), utcDate = clock({ day: "numeric", month: "short", year: "numeric" }), utcTime = clock({ hour: "2-digit", minute: "2-digit" });
export const between = (a: string, b: string) => (a.slice(0, 10) === b.slice(0, 10) ? `${utc(a)} to ${utcTime(b)}` : `${utc(a)} to ${utc(b)}`);
export const iso = (ms: number) => `${new Date(ms).toISOString().slice(0, 19)}Z`;
/** How long something took or lasted, from seconds. */
export function lasted(s: number): string {
  if (s < 90) return `${Math.max(1, Math.round(s))} s`;
  const m = Math.round(s / 60), h = Math.floor(m / 60);
  return m < 60 ? `${m} min` : h < 48 ? `${h} h${m % 60 ? ` ${m % 60} min` : ""}` : `${Math.floor(h / 24)} days`;
}
export const size = (n: number | null | undefined) => (n === null || n === undefined ? "–" : n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${(n / 1024).toFixed(0)} KB` : n < 1024 ** 3 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${(n / 1024 ** 3).toFixed(2)} GB`);
/** The part of an identity people know it by. The whole of it is on the tooltip. */
export function short(actor?: string | null): string {
  if (!actor) return "–";
  const s = actor.replace(/^arn:aws[\w-]*:(iam|sts)::/, "").replace(/^\d{12}:/, ""), sso = /AWSReservedSSO_(.+?)(?:_[0-9a-f]+)?$/.exec(s);
  if (sso) return `${sso[1]} (SSO)`;
  return s === "root" ? "Root user" : s.replace(/^(user|role|assumed-role|federated-user|service)\//, "");
}
const kindOf = (actor: string) => (/(:|^)root$/.test(actor) ? "aws_iam_user" : /role\//.test(actor) ? "aws_iam_role" : /user\//.test(actor) ? "user" : /amazonaws\.com$|^AWS/.test(actor) ? "service_principal" : "access_key");
export const ActorMark = ({ actor, person, className }: { actor: string; person?: boolean; className?: string }) => <KindMark type={person ? "person" : kindOf(actor)} className={className} />;
export const service = (s?: string | null) => s?.replace(/\.amazonaws\.com$/, "") ?? "";

export const RANK: Record<string, number> = { critical: 4, high: 3, medium: 2, low: 1, info: 0 };
export const grave = (s?: string | null) => s === "critical" || s === "high";
export const worse = (a: string, b: string) => ((RANK[b] ?? -1) > (RANK[a] ?? -1) ? b : a);
export const LEVELS = ["critical", "high", "medium", "low", "info"] as const;
export const sevColor = (s: string) => (s === "info" ? "var(--line-strong)" : `var(--sev-${s})`);
export const VERDICTS: Record<string, [tone: Tone, words: string]> = {
  Compromised: ["bad", "Somebody got in"], Suspicious: ["bad", "Signs of an attack"], "Needs review": ["wait", "Some things need an answer"], "No evidence of compromise": ["good", "Nothing points to an attacker"],
};
/** What the analysis thinks of one incident, the worst first. */
export const JUDGED: Record<string, Tone> = { "External compromise": "bad", "Possible insider misuse": "bad", "Risky change or mistake": "wait", "Needs review": "brand", "Routine admin activity": "neutral" };
export const judged = (a: Analysis) => Object.entries(a.assessment_counts ?? {}).filter(([, n]) => n > 0).sort(([x], [y]) => Object.keys(JUDGED).indexOf(x) - Object.keys(JUDGED).indexOf(y));

/* ---- small parts --------------------------------------------------------------------------- */
/** A value of the logs. Pressing it shows the events that have it. */
export function Value({ k, v, children, className, mono }: { k: string; v?: string | null; children?: React.ReactNode; className?: string; mono?: boolean }) {
  const { go } = useCase();
  if (!v) return <span className="text-ink-3">–</span>;
  return <button type="button" title={`${v}\nShow its events`} onClick={(e) => { e.stopPropagation(); go("events", { [k]: v }); }} className={cn("max-w-full rounded-sm text-left underline-offset-2 hover:text-brand-ink hover:underline", mono && "font-mono text-[0.92em]", className ?? "truncate")}>{children ?? v}</button>;
}
/** The kinds of an attack in the order they came, as one chain. */
export const Chain = ({ items, className }: { items: string[]; className?: string }) => <span className={cn("flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-ink-2", className)}>{items.map((t, i) => <span key={t} className="flex items-center gap-1.5">{i > 0 && <span aria-hidden className="text-ink-3">›</span>}{t}</span>)}</span>;
export const share = (n: number, of: number) => (of ? `${((n / of) * 100).toFixed(n / of < 0.01 && n ? 2 : 1)}%` : "");
/** One of a few numbers in a strip. With `onClick` it leads to what it counts. */
export function Fact({ label, value, note, onClick, title, hot }: { label: string; value: React.ReactNode; note?: React.ReactNode; onClick?: () => void; title?: string; hot?: boolean }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag {...(onClick && { type: "button" as const, onClick })} title={title} className={cn("cell flex min-w-0 flex-col bg-surface px-5 py-4 text-left transition-colors", onClick && "hover:bg-soft")}>
      <span className="flex items-center gap-2 text-ink-2">{hot && <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-bad" />}<span className="truncate">{label}</span></span>
      <span className="figure mt-1 truncate text-2xl">{typeof value === "number" ? int(value) : value}</span>
      <span className="truncate text-sm text-ink-3">{note || "\u00a0"}</span>
    </Tag>
  );
}
