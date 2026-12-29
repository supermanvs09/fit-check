"use client";
import Link from "next/link";
import { ago } from "@/lib/format";
import { useCan, useGet, useNames } from "@/lib/hooks";
import type { Alert, Finding, PageOf, Plan, Sev, Todo } from "@/lib/types";
import { PlatformTile } from "./brand";
import { Severity } from "./labels";
import { Badge } from "./ui";

/** Where a thing to do is done. */
export const todoLink = (t: Todo) => (t.kind === "alert" ? `/notifications/alerts?open=${t.id}` : t.kind === "anomaly" ? `/genome/${t.subject_id}` : t.kind === "leak" ? `/exposure?open=${t.id}` : `/plans/${t.id}`);
export const TODO: Record<Todo["kind"], string> = { plan_review: "To approve", plan_apply: "To carry out", alert: "Alert", anomaly: "Unusual behaviour", leak: "Exposed secret" };

export type Task = { key: string; to: string; what: string; title: string; line: string; severity: Sev; platform: string; type?: string | null; at: string };
/** What was given to this person by name: findings, alerts and fixes. Each list is asked for its first lines only. */
export function useMine() {
  const can = useCan()("write"), ask = { page_size: 10 }, f = useGet<PageOf<Finding>>(can ? "/posture/findings" : null, { ...ask, assigned_to: "me" }), a = useGet<PageOf<Alert>>(can ? "/alerts" : null, { ...ask, assigned_to: "me", status: "open,acknowledged" }), p = useGet<PageOf<Plan>>(can ? "/plans" : null, { ...ask, mine: true, status: "draft,approved,not_fixed" });
  const tasks: Task[] = [
    ...(p.data?.data ?? []).map((x) => ({ key: `p${x.id}`, to: `/plans/${x.id}`, what: x.status === "draft" ? "Draft of a fix" : "Fix to carry out", title: x.title, line: x.subject_name, severity: x.risk_level as Sev, platform: x.platform, type: x.type, at: x.created_at })),
    ...(a.data?.data ?? []).map((x) => ({ key: `a${x.id}`, to: `/notifications/alerts?open=${x.id}`, what: "Alert", title: x.title, line: x.detail || x.subject_name, severity: x.severity, platform: x.platform, type: x.type, at: x.created_at })),
    ...(f.data?.data ?? []).map((x) => ({ key: `f${x.id}`, to: `/findings/${x.id}`, what: "Finding", title: x.rule_name, line: x.subject_name, severity: x.severity, platform: x.platform, type: x.type, at: x.first_seen })),
  ];
  return { ready: !can || Boolean(f.data && a.data && p.data), can, tasks, count: { findings: f.data?.pagination.total_count ?? 0, alerts: a.data?.pagination.total_count ?? 0, plans: p.data?.pagination.total_count ?? 0 }, total: [f, a, p].reduce((n, q) => n + (q.data?.pagination.total_count ?? 0), 0) };
}
/** Things to do as rows. The whole row opens the place where it is done. */
export function Tasks({ items, label }: { items: Task[]; label: string }) {
  const n = useNames();
  return (
    <ul aria-label={label} className="divide-y">
      {items.map((t) => (
        <li key={t.key}><Link href={t.to} className="pick group flex items-center gap-3.5 px-5 py-3.5">
          <PlatformTile name={t.platform} type={t.type} />
          <span className="min-w-0 flex-1"><span className="block truncate font-medium group-hover:underline">{t.title}</span><span className="block truncate text-sm text-ink-2">{t.line || n.short(t.platform)}</span></span>
          <Badge className="max-md:hidden">{t.what}</Badge><Severity value={t.severity} className="w-24 max-sm:hidden" /><span className="w-24 shrink-0 text-right text-sm text-ink-3 max-sm:w-auto">{ago(t.at)}</span>
        </Link></li>
      ))}
    </ul>
  );
}
