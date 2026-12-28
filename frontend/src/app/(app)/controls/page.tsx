"use client";
import { ListChecks } from "lucide-react";
import Link from "next/link";
import { ago, int } from "@/lib/format";
import { useNames } from "@/lib/hooks";
import type { RuleRow } from "@/lib/types";
import { PlatformTile } from "@/components/brand";
import { Severity, SEVS } from "@/components/labels";
import { FilterBar, ListTable, useList } from "@/components/lists";
import { Badge, Page, Tabs } from "@/components/ui";
import { human } from "@/lib/format";

type Counts = { all: number; failing: number; passing: number; no_data: number; off: number };
const FRAMES = ["CIS AWS", "CIS Controls", "CIS Kubernetes", "ISO 27001", "NIST 800-53", "OWASP", "PCI DSS 4", "SOC 2"];
export default function Controls() {
  const n = useNames(), list = useList<RuleRow, Counts>("/posture/checks", { fields: [
    { key: "state", label: "State", options: [["failing", "Not met"], ["passing", "Met"], ["no_data", "Not known yet"], ["off", "Switched off"]] }, { key: "severity", label: "Severity", options: SEVS.map((s) => [s, human(s)]) }, { key: "pillar", label: "Area", options: (n.meta?.pillars ?? []).map((p) => [p.code, p.name]) },
    { key: "category", label: "Topic", options: (n.meta?.categories ?? []).map((c) => [c.code, c.name]) }, { key: "framework", label: "Standard", options: FRAMES.map((f) => [f, f]) }] }), c = list.counts;
  return (
    <Page wide back={{ href: "/posture", label: "Posture" }} title="Controls" about="What every identity, credential, role and resource is measured against. Only controls of platforms you connected are listed.">
      <Tabs label="Which controls" value={list.params.get("state") ?? ""} onChange={(v) => list.set({ state: v })} items={[{ key: "", label: "All", count: c?.all }, { key: "failing", label: "Not met", count: c?.failing }, { key: "passing", label: "Met", count: c?.passing }, { key: "no_data", label: "Not known yet", count: c?.no_data }, { key: "off", label: "Switched off", count: c?.off }]} />
      <FilterBar list={list} placeholder="Name or number" />
      <ListTable<RuleRow> list={list} id={(r) => r.rule_id} label="Controls" head={["Control", "Severity", { label: "Topic", cut: 2 }, "Result", { label: "Not met since", cut: 1 }]} empty={{ title: "No controls yet", text: "They appear once a platform is connected.", icon: ListChecks }}
        row={(r) => (
          <>
            <td><div className="flex items-center gap-3"><PlatformTile name={r.platform} tip /><div className="min-w-0"><Link href={`/controls/${r.rule_id}`} className="block max-w-[30rem] truncate font-medium hover:underline">{r.check_title}</Link><p className="text-sm text-ink-2">{r.rule_id}{!r.enabled && ", switched off"}</p></div></div></td>
            <td><Severity value={r.severity} /></td><td className="whitespace-nowrap text-ink-2">{r.category_name}</td>
            <td>{!r.enabled ? <Badge>Switched off</Badge> : r.evaluated === 0 ? <span className="text-ink-3">Not known yet</span> : r.failed ? <span className="flex items-center gap-3"><span aria-hidden className="h-2 w-24 overflow-hidden rounded-full bg-[var(--track)]"><span className="block h-full rounded-full bg-[var(--sev-critical)]" style={{ width: `${Math.max(4, (r.failed / r.evaluated) * 100)}%` }} /></span><span className="num whitespace-nowrap">{int(r.failed)} of {int(r.evaluated)} need a fix</span></span> : <span className="num whitespace-nowrap text-good-ink">All {int(r.evaluated)} meet it</span>}</td>
            <td className="whitespace-nowrap text-ink-2">{r.since ? ago(r.since) : "–"}</td>
          </>)} />
    </Page>
  );
}
