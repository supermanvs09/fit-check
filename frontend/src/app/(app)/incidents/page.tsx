"use client";
import { CheckCircleIcon, HandIcon, ShieldWarningIcon, SirenIcon, WavesIcon } from "@phosphor-icons/react";
import { ArrowRight, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { ago, plural } from "@/lib/format";
import { useCan, useNames } from "@/lib/hooks";
import type { Incident, IncidentCounts } from "@/lib/types";
import { PlatformStack } from "@/components/brand";
import { Assign } from "@/components/incident-acts";
import { Assigned, lasted, PRIORITIES, Priority, Reached, STAGE } from "@/components/incident";
import { usePerson } from "@/components/labels";
import { FilterBar, ListTable, PickBar, useList, usePicked } from "@/components/lists";
import { Choices } from "@/components/stats";
import { Badge, Button, LinkButton, Page, Panel, Ring } from "@/components/ui";

const mins = (s: number | null) => (s === null ? "" : lasted(new Date(0).toISOString(), new Date(s * 1000).toISOString()));
export default function Incidents() {
  const can = useCan()("write"), n = useNames(), person = usePerson(), list = useList<Incident, IncidentCounts>("/incidents", { fixed: { view: "open" }, fields: [
    { key: "view", label: "Show", options: [] }, { many: true, key: "priority", label: "Priority", options: PRIORITIES }, { many: true, key: "platform", label: "Platform", options: [["active_directory", "Active Directory"], ["entra", n.short("entra")], ["okta", n.short("okta")], ["ping", n.short("ping")], ["aws", n.short("aws")]] },
    { key: "assigned", label: "Assigned", options: [["me", "To me"], ["nobody", "To nobody"], ["somebody", "To somebody"]] } ] });
  const c = list.counts, view = list.params.get("view") || "open", assigned = list.params.get("assigned"), prio = list.params.get("priority"), on = view !== "open" ? view : assigned === "nobody" && !prio ? "nobody" : prio === "P1" && !assigned ? "urgent" : assigned || prio ? "" : "open";
  const [picked, setPicked] = usePicked(list.key), [ask, setAsk] = useState(false), plain = on === "open" && !list.params.get("q") && !list.params.get("platform") && !list.params.get("page"), top = plain ? list.rows[0] : undefined, off = (list.q.data as { available?: boolean } | undefined)?.available === false;
  return (
    <Page wide title="Incident management" about="Attacks on your identities, put together from single events. The most urgent one comes first.">
      <Choices label="Incidents" on={on} items={[
        { key: "open", label: "Open", value: c?.open ?? "–", icon: ShieldWarningIcon, note: c ? plural(c.steps_open, "mitigation") + " to do" : "", href: "/incidents" },
        { key: "urgent", label: "Act now", value: c?.urgent ?? "–", icon: SirenIcon, note: "Priority 1", href: "/incidents?priority=P1", hot: Boolean(c?.urgent) },
        { key: "nobody", label: "Not assigned", value: c?.nobody ?? "–", icon: HandIcon, note: "Nobody looks at them yet", href: "/incidents?assigned=nobody" },
        { key: "resolved", label: "Resolved", value: c?.resolved ?? "–", icon: CheckCircleIcon, note: c?.median_seconds ? `Half of them within ${mins(c.median_seconds)}` : "", href: "/incidents?view=resolved" },
        { key: "minor", label: "Without a critical step", value: c?.minor ?? "–", icon: WavesIcon, note: "Kept for reference", href: "/incidents?view=minor" }]} />
      {top && top.priority === "P1" && <First r={top} />}
      <FilterBar list={list} placeholder="Number, title or account" />
      <ListTable<Incident> list={list} id={(r) => r.id} name={(r) => r.title} label="Incidents" picked={can && view === "open" ? picked : undefined} onPick={setPicked}
        head={["Incident", "How far it got", { label: "Accounts", cut: 2 }, view === "resolved" ? "Took" : "Mitigations", { label: view === "resolved" ? "Resolved by" : "Assigned to", cut: 1 }, view === "resolved" ? "Resolved" : "Last activity"]}
        empty={{ title: off ? "No threat detection connected" : view === "open" ? "No open incidents" : "None", text: off ? "Incidents come from the tables of your threat detection. They were not found for this company." : view === "open" ? "Nothing on your identities looks like an attack right now." : "Nothing here yet.", icon: ShieldCheck }}
        row={(r) => (
          <>
            <td><div className="flex items-center gap-3.5"><Priority value={r.priority} /><div className="min-w-0"><Link href={`/incidents/${r.id}`} className="block max-w-[26rem] truncate font-medium hover:underline" title={r.title}>{r.title}</Link><p className="flex items-center gap-2 truncate text-sm text-ink-2"><span className="num">{r.id}</span>{r.false_positive && <Badge>False positive</Badge>}<PlatformStack names={r.platforms} /><span className="truncate">{r.platforms.map(n.short).join(", ")}</span></p></div></div></td>
            <td><Reached stages={r.stages} /></td>
            <td><span className="block max-w-44 truncate" title={r.accounts.map((a) => a.name).join(", ")}>{r.accounts[0]?.name ?? "–"}{r.accounts.length > 1 && <span className="text-ink-2"> and {r.accounts.length - 1} more</span>}</span></td>
            {view === "resolved" ? <td className="whitespace-nowrap">{lasted(r.first_at, r.resolved_at)}</td> : <td><Done {...r.actions} /></td>}
            <td>{view === "resolved" ? person(r.resolved_by) : <Assigned to={r.assigned} />}</td>
            <td className="whitespace-nowrap text-ink-2">{ago(view === "resolved" ? r.resolved_at : r.last_at)}</td>
          </>)} />
      <PickBar n={picked.length} clear={() => setPicked([])} label="With the chosen incidents"><Button size="sm" look="primary" onClick={() => setAsk(true)}>Assign</Button></PickBar>
      {ask && <Assign ids={picked} onClose={(ok) => { setAsk(false); if (ok) setPicked([]); }} />}
    </Page>
  );
}
const Done = ({ all, done }: { all: number; done: number }) => all === 0 ? <span className="text-ink-3">None</span> : <span className="inline-flex items-center gap-2 whitespace-nowrap"><Ring value={(done / all) * 100} color={done === all ? "var(--good)" : "var(--progress)"} /><span className="num">{done} of {all}</span></span>;
/** The one that cannot wait: what happened, how far it got, and what is still open. */
function First({ r }: { r: Incident }) {
  const n = useNames(), last = STAGE[r.stages.at(-1) ?? ""] ?? STAGE[""], left = r.actions.all - r.actions.done;
  return (
    <Panel className="mb-5 overflow-hidden" body="p-0">
      <div className="grid lg:grid-cols-[minmax(0,1fr)_19rem]">
        <div className="min-w-0 p-5 md:p-6">
          <p className="flex flex-wrap items-center gap-2.5 text-sm text-ink-2"><Priority value={r.priority} /><span className="num">{r.id}</span><span>{r.platforms.map(n.short).join(", ")}</span><span>Last activity {ago(r.last_at)}</span></p>
          <h2 className="mt-3 text-xl"><Link href={`/incidents/${r.id}`} className="hover:underline">{r.title}</Link></h2>
          {r.summary && <p className="mt-1.5 max-w-prose text-ink-2">{r.summary}</p>}
          <ol aria-label="Stages of the attack" className="mt-5 flex flex-wrap items-center gap-y-2">
            {r.stages.map((s, i) => { const [name, Sign] = STAGE[s] ?? STAGE[""], end = i === r.stages.length - 1; return <li key={s} className="flex items-center">{i > 0 && <span aria-hidden className="h-px w-4 bg-line-strong" />}<span className={cn("inline-flex items-center gap-1.5 rounded-full border py-1 pl-2 pr-3 text-sm", end ? "border-transparent bg-ink text-surface" : "bg-surface")}><Sign aria-hidden weight={end ? "fill" : "regular"} className="size-4" />{name}</span></li>; })}
          </ol>
        </div>
        <div className="flex flex-col justify-between gap-5 bg-soft p-5 max-lg:border-t md:p-6 lg:border-l">
          <dl className="space-y-2.5 [&>div]:flex [&>div]:justify-between [&>div]:gap-4 [&_dt]:text-ink-2"><div><dt>Went on for</dt><dd className="num">{lasted(r.first_at, r.last_at)}</dd></div><div><dt>Got as far as</dt><dd className="text-right">{last[0]}</dd></div><div><dt>Accounts involved</dt><dd className="num">{r.accounts.length}</dd></div><div><dt>Mitigations to do</dt><dd>{left ? <Badge tone="wait">{left} of {r.actions.all}</Badge> : <Badge tone="good">All done</Badge>}</dd></div><div><dt>Assigned to</dt><dd><Assigned to={r.assigned} /></dd></div></dl>
          <LinkButton look="primary" href={`/incidents/${r.id}`} className="w-full">Open the incident<ArrowRight /></LinkButton>
        </div>
      </div>
    </Panel>
  );
}
