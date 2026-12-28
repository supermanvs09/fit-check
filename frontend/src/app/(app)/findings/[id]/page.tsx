"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useGet } from "@/lib/hooks";
import type { FindingFull } from "@/lib/types";
import { PlatformTile } from "@/components/brand";
import { FindingRest, QuickHint, Seen, useFinding } from "@/components/finding";
import { Severity } from "@/components/labels";
import { Chain, Facts, factsOf, Harm, Outcome, Repair } from "@/components/told";
import { Count, Load, Page, Panel } from "@/components/ui";

export default function FindingPage() {
  const { id } = useParams<{ id: string }>(), q = useGet<FindingFull>(`/posture/findings/${id}`, undefined, { keep: false });
  return <Load q={q} page>{(f) => <View f={f} />}</Load>;
}
/** On the left what is wrong, on the right what to do about it: both grow without pushing the other away. The rest is in tabs below. */
function View({ f }: { f: FindingFull }) {
  const x = useFinding(f), n = factsOf(f), open = f.status === "open";
  return (
    <Page wide back={{ href: "/findings", label: "Findings" }} face={<PlatformTile name={f.platform} type={f.type} className="size-12" />} title={f.title} actions={<>{x.copy}{x.main}{x.menu}</>}
      about={<span className="flex flex-wrap items-center gap-x-3 gap-y-1.5"><Severity value={f.severity} /><Seen f={f} /><Link href={`/integrations/${f.connection_id}`} className="hover:underline">{f.connection_name}</Link><Link href={`/guardrails/${f.rule_id}`} className="num hover:underline">{f.rule_id}</Link></span>}>
      <div className="mb-4"><Chain f={f} /></div>
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(25rem,1fr)]">
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
          <Panel title={<span className="flex items-center gap-2.5">What is wrong{n > 1 && <Count n={n} />}</span>}><Facts f={f} /></Panel>
          <Panel title="What it can lead to"><Harm f={f} /></Panel>
        </div>
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 [@media(min-width:80rem)_and_(min-height:62rem)]:sticky [@media(min-width:80rem)_and_(min-height:62rem)]:top-4">
          {!open && <Panel title="How it ended"><Outcome f={f} /></Panel>}
          <Repair f={f} top={open && <Outcome f={f} className="border-b p-5" />} end={open && <QuickHint f={f} />} />
        </div>
        <div className="min-w-0 xl:col-span-2"><FindingRest f={f} /></div>
      </div>
      {x.planning}{x.asking}
    </Page>
  );
}
