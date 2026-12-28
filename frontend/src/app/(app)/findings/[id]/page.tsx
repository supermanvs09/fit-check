"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useGet } from "@/lib/hooks";
import type { FindingFull } from "@/lib/types";
import { PlatformTile } from "@/components/brand";
import { FindingFacts, FindingHit, FindingLog, FindingStandards, Seen, useFinding } from "@/components/finding";
import { Severity } from "@/components/labels";
import { Chain, Facts, Harm, Outcome, Repair } from "@/components/told";
import { Load, Page, Panel } from "@/components/ui";

export default function FindingPage() {
  const { id } = useParams<{ id: string }>(), q = useGet<FindingFull>(`/posture/findings/${id}`, undefined, { keep: false });
  return <Load q={q} page>{(f) => <View f={f} />}</Load>;
}
/** On the left the story: how it hangs together, what it can lead to, what to do. On the right what it brings and the facts. */
function View({ f }: { f: FindingFull }) {
  const x = useFinding(f), alone = !f.affected_subjects.length && !f.affected_count;
  return (
    <Page wide back={{ href: "/findings", label: "Findings" }} face={<PlatformTile name={f.platform} type={f.type} className="size-12" />} title={f.title} actions={<>{x.copy}{x.main}{x.menu}</>}
      about={<span className="flex flex-wrap items-center gap-x-3 gap-y-1.5"><Severity value={f.severity} /><Seen f={f} /><Link href={`/integrations/${f.connection_id}`} className="hover:underline">{f.connection_name}</Link><Link href={`/controls/${f.rule_id}`} className="num hover:underline">{f.rule_id}</Link></span>}>
      <div className="mb-4"><Chain f={f} /></div>
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
          <Panel title="What is wrong"><Facts f={f} /></Panel>
          <Panel title="What it can lead to"><Harm f={f} /></Panel>
          <Repair f={f} />
          <Panel title="History"><FindingLog f={f} /></Panel>
        </div>
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 max-lg:order-first md:max-lg:grid-cols-2 lg:sticky lg:top-4">
          <Panel title={f.status === "open" ? "What the fix brings" : "How it ended"}><Outcome f={f} /></Panel>
          <Panel title="Details" className="max-md:hidden"><FindingFacts f={f} className="grid-cols-[8.5rem_minmax(0,1fr)]" /></Panel>
          {!alone && <Panel title="Acts through it" about="Tell their owners before you change something." className="max-lg:hidden"><FindingHit f={f} /></Panel>}
          <Panel title="Standards" about="Fixing this counts towards" className="max-lg:hidden"><FindingStandards f={f} /></Panel>
        </div>
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2 lg:hidden">
          <Panel title="Details" className="md:hidden"><FindingFacts f={f} className="grid-cols-[8.5rem_minmax(0,1fr)]" /></Panel>
          {!alone && <Panel title="Acts through it"><FindingHit f={f} /></Panel>}
          <Panel title="Standards" about="Fixing this counts towards"><FindingStandards f={f} /></Panel>
        </div>
      </div>
      {x.planning}{x.asking}
    </Page>
  );
}
