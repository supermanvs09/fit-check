"use client";
import { FlagIcon } from "@phosphor-icons/react";
import { Check, Info, Undo2, UserPlus } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { ago, plural } from "@/lib/format";
import { useAct, useCan, useGet, useNames, useParam } from "@/lib/hooks";
import type { IncidentFull } from "@/lib/types";
import { PlatformTile } from "@/components/brand";
import { Assigned, moment, Priority } from "@/components/incident";
import { Blast } from "@/components/blast";
import { Story } from "@/components/story";
import { Assign, FalsePositive, Resolve } from "@/components/incident-acts";
import { chain, CriticalPill, Events, Investigation, Mitigations, Raised, raised } from "@/components/incident-tabs";
import { usePerson } from "@/components/labels";
import { Badge, Button, Empty, Load, Note, Page, Panel, Tabs, Tip } from "@/components/ui";

export default function IncidentPage() {
  const { id } = useParams<{ id: string }>(), router = useRouter(), q = useGet<IncidentFull>(`/incidents/${id}`, undefined, { keep: false }), into = q.data?.state === "merged" ? q.data.merged_into : null;
  // One that went into another is not a page of its own any more.
  useEffect(() => { if (into) router.replace(`/incidents/${into}`); }, [into, router]);
  return <Load q={q} page>{(d) => (d.state === "merged" ? <Page title={d.id} back={{ href: "/incidents", label: "Incidents" }}><Panel><Empty title="Part of another incident">{d.merged_into ? <Link href={`/incidents/${d.merged_into}`} className="underline">Open {d.merged_into}</Link> : "Your threat detection put it together with another one."}</Empty></Panel></Page> : <View d={d} />)}</Load>;
}
/** What the tabs were called before, for links that somebody kept. */
const BEFORE: Record<string, string> = { story: "map", mitigations: "mitigation", moves: "blast", activity: "investigation" };
function View({ d }: { d: IncidentFull }) {
  const can = useCan()("write"), n = useNames(), person = usePerson(), [at, setTab] = useParam("tab", "investigation"), [ask, setAsk] = useState<"" | "assign" | "false" | "resolve">(""), tab = BEFORE[at] ?? at;
  const open = d.state === "open", wrong = d.false_positive, platforms = [...new Set(d.alerts.map((a) => a.platform))], critical = d.critical ?? chain(d).filter((s) => s.severity === "critical").length, again = useAct(() => api.post("/incidents/actions", { ids: [d.id], action: "reopen" }), { done: "Open again" });
  return (
    <Page wide back={{ href: "/incidents", label: "Incidents" }} face={<PlatformTile name={platforms[0] ?? "incident"} className="size-12" />} title={d.title}
      about={<span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">{open ? <Badge tone="bad">Open</Badge> : wrong ? <Badge>False positive</Badge> : <Badge tone="good"><Check aria-hidden />Resolved {ago(d.resolved_at)} by {person(d.resolved_by)}</Badge>}<Priority value={d.priority} /><span>Detected <span className="num text-ink">{moment(d.first_at)}</span></span><span className="num text-ink">{d.id}</span>{critical > 0 && <CriticalPill n={critical} />}<span>{platforms.map(n.platform).join(", ")}</span><span className="inline-flex items-center gap-2">Assigned to <Assigned to={d.assigned} /></span></span>}
      actions={can && (open ? <><Button onClick={() => setAsk("assign")}><UserPlus />{d.assigned ? "Assign again" : "Assign"}</Button><Button onClick={() => setAsk("false")}><FlagIcon />False positive</Button><Tip text={d.left ? `${plural(d.left, "mitigation is", "mitigations are")} still open. See the tab Mitigation.` : "Everything is dealt with"}><span><Button look="primary" disabled={d.left > 0} onClick={() => setAsk("resolve")}><Check />Resolve</Button></span></Tip></> : wrong && <Button busy={again.isPending} onClick={() => again.mutate()}><Undo2 />Open again</Button>)}>
      {wrong && <Note icon={FlagIcon} className="mb-5"><b className="font-semibold">No attack.</b> {person(wrong.by)} called this a false positive {ago(wrong.at)}: {wrong.reason}</Note>}
      <Tabs label="Parts of the incident" value={tab} onChange={setTab} className="mb-5" items={[{ key: "investigation", label: "Investigation" }, { key: "mitigation", label: "Mitigation", count: d.actions.length }, { key: "map", label: "MITRE attack map" }, { key: "blast", label: "Blast radius" }, { key: "events", label: "Triggered events", count: d.alerts.length }, { key: "alerts", label: "Alerts raised", count: raised(d).length }]} />
      {tab === "investigation" && <Investigation d={d} can={can} go={setTab} />}
      {tab === "mitigation" && <Mitigations d={d} can={can && open} />}
      {tab === "map" && (d.story.length ? <Story d={d} /> : <Panel><Empty title="No events yet" icon={Info}>Your threat detection wrote no single events for this incident.</Empty></Panel>)}
      {tab === "blast" && <Blast d={d} />}
      {tab === "events" && <Events d={d} />}
      {tab === "alerts" && <Raised d={d} />}
      {ask === "assign" && <Assign ids={[d.id]} now={d.assigned?.to} onClose={() => setAsk("")} />}{ask === "resolve" && <Resolve id={d.id} onClose={() => setAsk("")} />}{ask === "false" && <FalsePositive id={d.id} left={d.left} onClose={() => setAsk("")} />}
    </Page>
  );
}
