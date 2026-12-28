"use client";
import { CertificateIcon, CrosshairIcon, FolderSimpleIcon, GaugeIcon, StackIcon, UserIcon, WarningIcon } from "@phosphor-icons/react";
import { Power, Wrench } from "lucide-react";
import { useParams } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { ago, int, plural } from "@/lib/format";
import { useAct, useCan, useGet, useNames } from "@/lib/hooks";
import type { RuleFull } from "@/lib/types";
import { PlatformTile } from "@/components/brand";
import { FindingDrawer, PlanDialog, Steps } from "@/components/finding";
import { Owner, Score, Severity, Thing, usePerson } from "@/components/labels";
import { PickBar, usePicked } from "@/components/lists";
import { Badge, Button, Checkbox, Confirm, Dialog, Empty, Field, LinkButton, Load, Note, Page, Panel, Rows, Table, Textarea } from "@/components/ui";

export default function ControlPage() {
  const { id } = useParams<{ id: string }>(), q = useGet<RuleFull>(`/posture/checks/${encodeURIComponent(id)}`, undefined, { keep: false });
  return <Load q={q} page>{(r) => <View r={r} />}</Load>;
}
function View({ r }: { r: RuleFull }) {
  const can = useCan(), n = useNames(), person = usePerson(), [off, setOff] = useState(false), [on, setOn] = useState(false), [reason, setReason] = useState(""), [open, setOpen] = useState<string | null>(null), [plan, setPlan] = useState(false), [picked, setPicked] = usePicked(r.rule_id);
  const flip = useAct((enabled: boolean) => api.patch(`/posture/checks/${encodeURIComponent(r.rule_id)}`, { enabled, reason }), { done: (_, v) => (v ? "Switched on. It counts from the next assessment." : "Switched off"), then: () => { setOff(false); setOn(false); } }), write = can("write");
  return (
    <Page wide back={{ href: "/guardrails", label: "Guardrails" }} face={<PlatformTile name={r.platform} className="size-12" />} title={r.check_title} about={<span className="flex flex-wrap items-center gap-x-3 gap-y-1"><span>{r.rule_id}, {n.platform(r.platform)}</span><Severity value={r.severity} />{!r.enabled && <Badge>Switched off</Badge>}</span>}
      actions={can("policies") && (r.enabled ? <Button onClick={() => setOff(true)}><Power />Switch off</Button> : <Button look="primary" onClick={() => setOn(true)}><Power />Switch on</Button>)}>
      {!r.enabled && <Note className="mb-5">This guardrail is off{r.updated_by && ` since ${person(r.updated_by)} switched it off`}. It costs nobody points and makes no findings.</Note>}
      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="grid grid-cols-1 gap-5">
          <Panel title={r.findings.length ? `${plural(r.counts.failed, "finding")}` : "Everything meets it"} about={r.findings.length ? r.rule_name : undefined} body={r.findings.length ? "p-0" : undefined}>
            {r.findings.length === 0 ? <Empty title="Nothing to fix" className="py-6">{r.counts.passed ? `${int(r.counts.passed)} were assessed.` : "Nothing of this kind was found yet."}</Empty> : (
              <Table label="What does not meet it" head={[...(write ? [{ label: <Checkbox key="a" hidden label="Select all" checked={picked.length === 0 ? false : picked.length === r.findings.length ? true : "indeterminate"} onChange={(v) => setPicked(v ? r.findings.map((f) => f.id) : [])} />, className: "w-10" }] : []), "Identity or resource", "Score", { label: "Owner", cut: 2 }, { label: "Since", cut: 1 }, { label: "", className: "w-16" }]}>
                {r.findings.map((f) => <tr key={f.id}>{write && <td><Checkbox hidden label={`Select ${f.subject_name}`} checked={picked.includes(f.id)} onChange={(v) => setPicked(v ? [...picked, f.id] : picked.filter((x) => x !== f.id))} /></td>}<td><Thing id={f.subject_id} name={f.subject_name} platform={r.platform} line={f.detail} slim /></td><td><Score value={f.score} /></td><td><Owner team={f.owner_team} /></td><td className="whitespace-nowrap text-ink-2">{ago(f.first_seen)}</td><td className="text-right"><Button size="sm" onClick={() => setOpen(f.id)} aria-label={`Fix ${f.subject_name}`}>Fix</Button></td></tr>)}
              </Table>)}
            {r.counts.failed > r.findings.length && <div className="border-t px-3 py-2"><LinkButton size="sm" look="quiet" href={`/findings?rule=${encodeURIComponent(r.rule_id)}`}>All {plural(r.counts.failed, "finding")}</LinkButton></div>}
          </Panel>
          <Panel title="How to fix it" about={r.fix}><Steps steps={r.steps} /></Panel>
        </div>
        <Panel title="About this guardrail">
          {r.counts.passed + r.counts.failed > 0 && <div className="mb-6"><div className="flex items-baseline justify-between"><p className="figure text-2xl">{Math.floor((r.counts.passed / (r.counts.passed + r.counts.failed)) * 100)}%</p><p className="text-sm text-ink-2">{int(r.counts.passed)} of {int(r.counts.passed + r.counts.failed)} meet it</p></div></div>}
          <p>{r.description}</p><p className="mt-2 text-ink-2">{r.risk}</p>
          <Rows className="mt-6 gap-y-4" items={[["Severity", <Severity key="s" value={r.severity} />, WarningIcon], ["Costs", plural(r.penalty_points, "point"), GaugeIcon], ["Area", n.pillar(r.pillar), CrosshairIcon], ["Topic", r.category_name, FolderSimpleIcon], ["Applies to", r.subject_types.map((t) => n.kind(t, 2)).join(", "), StackIcon], ["Results", [`${int(r.counts.failed)} not met`, `${int(r.counts.passed)} met`, r.counts.accepted && `${r.counts.accepted} accepted`, r.counts.no_data && `${r.counts.no_data} not known`].filter(Boolean).join(", "), UserIcon], ["Standards", <span key="f" className="flex flex-wrap gap-1.5">{r.compliance_tags.map((t) => <Badge key={t}>{t}</Badge>)}</span>, CertificateIcon]]} />
        </Panel>
      </div>
      <PickBar n={picked.length} clear={() => setPicked([])} label="With the chosen"><Button size="sm" look="primary" onClick={() => setPlan(true)}><Wrench />Make {picked.length === 1 ? "a fix" : "fixes"}</Button></PickBar>
      {plan && <PlanDialog ids={picked} subjects={new Set(r.findings.filter((f) => picked.includes(f.id)).map((f) => f.subject_id)).size} onClose={() => setPlan(false)} />}
      {open && <FindingDrawer id={open} onClose={() => setOpen(null)} />}
      <Dialog open={off} onClose={() => setOff(false)} title="Switch this guardrail off" about="For everybody in this workspace. Its open findings close and the scores rise, although nothing got safer.">
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); flip.mutate(false); }}><Field label="Reason" help="Goes into the audit log."><Textarea autoFocus required rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field><div className="flex justify-end gap-2"><Button onClick={() => setOff(false)}>Cancel</Button><Button type="submit" look="danger" busy={flip.isPending} disabled={!reason.trim()}>Switch off</Button></div></form>
      </Dialog>
      <Confirm open={on} onClose={() => setOn(false)} onYes={() => flip.mutate(true)} busy={flip.isPending} title="Switch this guardrail on" yes="Switch on">Whatever does not meet it loses points and shows up in the findings.</Confirm>
    </Page>
  );
}
