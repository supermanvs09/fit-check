"use client";
import { ArrowUpRight, Download } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/cn";
import { int, percent } from "@/lib/format";
import { useCan, useGet, useParam } from "@/lib/hooks";
import type { Posture, RuleRow } from "@/lib/types";
import { PlatformTile } from "@/components/brand";
import { Severity } from "@/components/labels";
import { FilterBar, ListTable, useList } from "@/components/lists";
import { Badge, Empty, LinkButton, Load, Page, Panel } from "@/components/ui";

const ABOUT: Record<string, string> = { "CIS AWS": "Benchmark for Amazon Web Services", "CIS Controls": "Safeguards of the Center for Internet Security", "CIS Kubernetes": "Benchmark for Kubernetes", "ISO 27001": "Information security management", "NIST 800-53": "Security and privacy controls", OWASP: "Risks of non-human identities", "PCI DSS 4": "Payment card data", "SOC 2": "Trust services criteria" };
const tone = (p: number) => `var(--band-${p >= 80 ? "healthy" : p >= 60 ? "fair" : p >= 40 ? "poor" : "critical"})`;
/** Every standard on the left, and on the right what of the chosen one is met and what is not. */
export default function Standards() {
  const q = useGet<Posture>("/posture/overview", { window: "30d" }), [pick, setPick] = useParam("standard"), can = useCan();
  return (
    <Page wide title="Standards" about="How much of each standard the controls here meet. It shows where you stand, it is not a certificate." actions={can("export") && <LinkButton href="/reports?new=compliance"><Download />Report</LinkButton>}>
      <Load q={q}>{(d) => {
        const items = [...d.frameworks].sort((a, b) => a.framework.localeCompare(b.framework)), on = items.find((f) => f.framework === pick) ?? [...items].sort((a, b) => b.evaluated - a.evaluated)[0];
        return !on ? <Panel><Empty title="No standards yet">They fill once a platform is connected and assessed.</Empty></Panel> : (
          <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[20rem_minmax(0,1fr)]">
            <ul aria-label="Standards" className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-1">
              {items.map((f) => <li key={f.framework}><button type="button" aria-pressed={f === on} onClick={() => setPick(f.framework)} className={cn("cell block w-full rounded-lg border bg-surface p-4 text-left transition-colors hover:border-line-strong", f === on && "border-line-strong bg-active")}><span className="flex items-baseline justify-between gap-3"><span className="font-medium">{f.framework}</span><span className="figure text-lg">{percent(Math.round(f.percent))}</span></span><span className="block text-sm text-ink-2">{ABOUT[f.framework]}</span><span aria-hidden className="mt-3 block h-1.5 overflow-hidden rounded-full bg-[var(--track)]"><span className="block h-full rounded-full" style={{ width: `${f.percent}%`, background: tone(f.percent) }} /></span></button></li>)}
            </ul>
            <section aria-label={on.framework} className="min-w-0">
              <div className="mb-4 flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-lg">{on.framework}</h2><p className="text-ink-2">{int(on.passed)} of {int(on.evaluated)} measurements meet it</p></div></div>
              <Parts key={on.framework} name={on.framework} />
            </section>
          </div>);
      }}</Load>
    </Page>
  );
}
function Parts({ name }: { name: string }) {
  const list = useList<RuleRow, { all: number }>("/posture/checks", { fixed: { framework: name }, fields: [{ key: "state", label: "State", first: "All", options: [["failing", "Not met"], ["passing", "Met"], ["no_data", "Not known yet"]] }] });
  return (
    <>
      <FilterBar list={list} placeholder="Control or number" />
      <ListTable<RuleRow> list={list} id={(r) => r.rule_id} label={`Controls of ${name}`} head={["Control", { label: "Part of the standard", cut: 1 }, "Severity", "Result"]} empty={{ title: "None", text: "No control of a connected platform belongs to this standard." }}
        row={(r) => { const parts = r.compliance_tags.filter((t) => t.startsWith(name)).map((t) => t.slice(name.length).trim()).filter(Boolean); return (
          <>
            <td><div className="flex items-center gap-3"><PlatformTile name={r.platform} tip /><Link href={`/controls/${r.rule_id}`} className="block max-w-[24rem] truncate font-medium hover:underline">{r.check_title}</Link></div></td>
            <td className="text-ink-2">{parts.join(", ") || "–"}</td><td><Severity value={r.severity} /></td>
            <td>{r.evaluated === 0 ? <span className="text-ink-3">Not known yet</span> : r.failed ? <Link href={`/findings?rule=${r.rule_id}`} className="num inline-flex items-center gap-1 whitespace-nowrap text-bad-ink hover:underline">{int(r.failed)} of {int(r.evaluated)} need a fix<ArrowUpRight aria-hidden className="size-3.5" /></Link> : <Badge tone="good">Met by all {int(r.evaluated)}</Badge>}</td>
          </>); }} />
    </>
  );
}
