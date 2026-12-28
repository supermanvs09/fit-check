"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useGet } from "@/lib/hooks";
import type { FindingFull } from "@/lib/types";
import { PlatformTile } from "@/components/brand";
import { FindingFacts, FindingHit, FindingLine, FindingLog, FindingStandards, Seen, useFinding } from "@/components/finding";
import { Severity } from "@/components/labels";
import { Told } from "@/components/told";
import { Load, Page, Panel, Tag } from "@/components/ui";

export default function FindingPage() {
  const { id } = useParams<{ id: string }>(), q = useGet<FindingFull>(`/posture/findings/${id}`, undefined, { keep: false });
  return <Load q={q} page>{(f) => <View f={f} />}</Load>;
}
function View({ f }: { f: FindingFull }) {
  const x = useFinding(f);
  return (
    <Page wide back={{ href: "/findings", label: "Findings" }} face={<PlatformTile name={f.platform} type={f.type} className="size-12" />} title={f.title} about={<FindingLine f={f} />} actions={<>{x.copy}{x.main}{x.menu}</>}>
      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2"><Severity value={f.severity} /><Link href={`/controls/${f.rule_id}`} className="inline-flex min-w-0 items-center gap-2 text-ink-2 hover:underline"><span className="num">{f.rule_id}</span><span>{f.rule_name}</span></Link><Tag>Fixed by hand</Tag><span className="sm:ml-auto"><Seen f={f} /></span></div>
      <Told f={f} wide />
      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Panel title="Details"><FindingFacts f={f} className="grid-cols-[8.5rem_minmax(0,1fr)]" /></Panel>
        <Panel title="Also affects" about={f.affected_subjects.length ? "These act through it. Tell their owners before you change something." : undefined}><FindingHit f={f} /></Panel>
        <Panel title="History"><FindingLog f={f} /></Panel>
        <Panel title="Standards"><FindingStandards f={f} /></Panel>
      </div>
      {x.planning}{x.asking}
    </Page>
  );
}
