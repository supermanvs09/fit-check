"use client";
import { ClockCountdownIcon, LightningIcon, StampIcon, WarningIcon, WrenchIcon } from "@phosphor-icons/react";
import { ShieldCheck } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/cn";
import { ago, dayMonth } from "@/lib/format";
import { useCan } from "@/lib/hooks";
import type { Plan } from "@/lib/types";
import { Score, Thing, usePerson, Who } from "@/components/labels";
import { FilterBar, ListTable, useList } from "@/components/lists";
import { StatRow } from "@/components/stats";
import { Badge, LinkButton, Note, Page } from "@/components/ui";

const RISK: Record<string, ["good" | "wait" | "bad", string]> = { low: ["good", "Low risk"], medium: ["wait", "Some risk"], high: ["bad", "High risk"] };
type Counts = { by_status: Record<string, number>; late: number; risky: number };
/** The two moments a fix waits for a person: before it is approved, and before it is carried out. */
export default function Approvals() {
  const person = usePerson(), may = useCan()("approve"), list = useList<Plan, Counts>("/plans", { every: 60_000, fixed: { status: "in_review" }, tally: (c) => ({ status: { "": c.by_status.in_review ?? 0, approved: c.by_status.approved ?? 0, not_fixed: c.by_status.not_fixed ?? 0 } }), fields: [
    { key: "status", label: "Waits", first: "To be approved", options: [["approved", "To be carried out"], ["not_fixed", "Still there after the fix"]] }, { many: true, key: "risk", param: "risk_level", label: "Risk", options: Object.entries(RISK).map(([k, [, l]]) => [k, l]) }, { key: "late", label: "Due", options: [["1", "Overdue"]], send: () => ({ late: true }) }, { key: "way", label: "Way", options: [["one_click", "One click"], ["guided", "By hand"]] }, { key: "mine", label: "Whose", options: [["1", "Written by or assigned to me"]], send: () => ({ mine: true }) }] }), c = list.counts, st = list.params.get("status") || "in_review";
  return (
    <Page wide title="Approvals" about="Fixes that wait for a second person, and approved ones that wait to be carried out.">
      <StatRow label="Approvals in numbers" items={[{ key: "a", label: "To be approved", value: c ? c.by_status.in_review ?? 0 : "–", icon: StampIcon, note: "By somebody who did not write them", href: "/approvals" }, { key: "c", label: "To be carried out", value: c ? c.by_status.approved ?? 0 : "–", icon: WrenchIcon, note: "Approved already", href: "/approvals?status=approved" }, { key: "l", label: "Overdue", value: c?.late ?? "–", icon: ClockCountdownIcon, note: "Approved or waiting, past the day set" }, { key: "h", label: "High risk", value: c?.risky ?? "–", icon: WarningIcon, note: "Can stop something, read them twice", href: "/approvals?risk=high" }]} />
      {!may && st === "in_review" && <Note className="mb-4">Administrators and operators approve. You can read every fix here.</Note>}
      <FilterBar list={list} placeholder="Title or identity" />
      <ListTable<Plan> list={list} id={(p) => p.id} label="Approvals" head={["Fix", "Risk", "For", "Score", { label: st === "in_review" ? "Approvals" : "Steps", cut: 1 }, { label: st === "in_review" ? "Asked by" : "Carried out by", cut: 3 }, { label: st === "in_review" ? "Asked" : "Due", cut: 2 }, { label: <span className="sr-only">Open</span>, className: "w-28" }]} empty={{ title: st === "in_review" ? "Nothing to approve" : "None", text: st === "in_review" ? "When somebody sends a fix for approval, it waits here." : "Nothing waits here.", icon: ShieldCheck }}
        row={(p) => { const late = p.due_at && new Date(p.due_at) < new Date(); return (
          <>
            <td><Link href={`/plans/${p.id}`} className="block max-w-[20rem] truncate font-medium hover:underline" title={p.title}>{p.title}</Link><p className="flex items-center gap-1 text-sm text-ink-2">Fix {p.number}{p.way === "one_click" && <><LightningIcon aria-hidden weight="fill" className="ml-1 size-3.5 text-brand-ink" />One click</>}</p></td><td><Badge tone={RISK[p.risk_level]?.[0]}>{RISK[p.risk_level]?.[1] ?? p.risk_level}</Badge></td><td><Thing id={p.subject_id} name={p.subject_name} platform={p.platform} type={p.type} line={p.connection_name} slim /></td>
            <td><span className="flex items-center gap-2 whitespace-nowrap"><Score value={p.score_now} />{p.score_after !== null && <><span aria-hidden className="text-ink-3">→</span><span className="num">{Math.round(p.score_after)}</span></>}</span></td>
            {st === "in_review" ? <><td className="num whitespace-nowrap text-ink-2">{p.approvals} of {p.required_approvals}</td><td>{person(p.created_by)}</td><td className="whitespace-nowrap text-ink-2">{ago(p.submitted_at ?? p.created_at)}</td></> : <><td className="num whitespace-nowrap text-ink-2">{p.way === "one_click" ? "By itself" : `${p.steps_done} of ${p.steps_total}`}</td><td><Who value={p.assigned_to} none="Nobody yet" /></td><td className={cn("whitespace-nowrap", late ? "text-bad-ink" : "text-ink-2")}>{p.due_at ? dayMonth(p.due_at) : "No day set"}</td></>}
            <td className="text-right"><LinkButton size="sm" href={`/plans/${p.id}`}>{st === "in_review" && may ? "Review" : "Open"}<span className="sr-only"> {p.title}</span></LinkButton></td>
          </>); }} />
    </Page>
  );
}
