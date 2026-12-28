"use client";
import { ArrowSquareOutIcon, BellIcon, CalendarBlankIcon, ChartLineUpIcon, CheckCircleIcon, FolderSimpleIcon, IdentificationBadgeIcon, PlugsConnectedIcon, SirenIcon, SpinnerIcon, UserIcon, UsersIcon, WarningIcon } from "@phosphor-icons/react";
import { BellOff, Check, Eye, UserCheck } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { ago, dateTime, human, int } from "@/lib/format";
import { useAct, useCan, useGet, useParam } from "@/lib/hooks";
import type { Alert, AlertCounts, PageOf } from "@/lib/types";
import { PlatformTile } from "@/components/brand";
import { FindingDrawer, PersonSelect, Said } from "@/components/finding";
import { Owner, Score, Severity, SEVS, Status, TypeTag, usePerson, Who } from "@/components/labels";
import { FilterBar, ListTable, PickBar, useList, usePicked } from "@/components/lists";
import { Checks, Links } from "@/components/record";
import { StatRow } from "@/components/stats";
import { useTrends } from "@/components/trends";
import { Button, Dialog, Field, LinkButton, Loading, Page, Rows, Tabs, type Row } from "@/components/ui";
import type { Rec } from "@/lib/types";

const KIND: Record<string, string> = { critical_finding: "New critical finding", exposed_secret: "Secret in source code", anomaly: "Unusual behaviour", score_drop: "Score fell", expiring: "Expires soon", sync_failed: "Cannot be read" };
const useAlertAct = (then?: () => void) => useAct((v: { ids: string[]; action: string; assigned_to?: string }) => api.post("/alerts/actions", v), { done: (_, v) => ({ acknowledge: "Marked as seen", close: "Closed", reopen: "Open again", assign: v.assigned_to ? "Assigned" : "Nobody assigned" })[v.action] ?? "Done", then });

export default function Alerts() {
  const move = useTrends(), can = useCan(), [open, setOpen] = useParam("open"), list = useList<Alert, AlertCounts>("/alerts", { fields: [{ key: "kind", label: "Kind", options: Object.entries(KIND) }, { key: "severity", label: "Severity", options: SEVS.map((s) => [s, human(s)]) }, { key: "mine", param: "assigned_to", label: "Assigned to", options: [["me", "Me"]] }, { key: "status", label: "Status", options: [] }], fixed: {}, every: 60_000 });
  const tab = list.params.get("status") ?? "open", shown = useList<Alert, AlertCounts>("/alerts", { fixed: { status: "open" }, fields: list.fields, every: 60_000 }), c = shown.counts, [picked, setPicked] = usePicked(shown.key), act = useAlertAct(() => setPicked([])), [assign, setAssign] = useState<string[] | null>(null);
  const seen = useAct(() => api.post("/alerts/seen", {}), { quiet: true }), mark = seen.mutate;
  useEffect(() => { mark(); }, [mark]);
  return (
    <Page wide title="Alerts" about="What changed for the worse, as it happens. Alerts about something that is fixed close by themselves.">
      <StatRow label="Alerts in numbers" items={[{ key: "o", label: "Open", value: c?.open ?? "–", icon: BellIcon, note: c ? `${int(c.last_7d)} new in 7 days` : "", ...move("alerts", "down") }, { key: "c", label: "Critical", value: c?.critical ?? "–", icon: SirenIcon, note: "Look at these now" }, { key: "h", label: "High", value: c?.high ?? "–", icon: WarningIcon, note: "Look at these today" }, { key: "x", label: "Closed", value: c?.closed ?? "–", icon: CheckCircleIcon, note: "" }]} />
      <Tabs label="Which alerts" value={tab} onChange={(v) => list.set({ status: v === "open" ? "" : v })} items={[{ key: "open", label: "Open", count: c?.open }, { key: "acknowledged", label: "Seen", count: c?.acknowledged }, { key: "closed", label: "Closed", count: c?.closed }]} />
      <FilterBar list={list} placeholder="Name or words" />
      <ListTable<Alert> list={shown} id={(r) => r.id} name={(r) => r.title} label="Alerts" picked={can("write") ? picked : undefined} onPick={setPicked} head={["Alert", "Severity", { label: "Kind", cut: 2 }, { label: "Assigned to", cut: 1 }, tab === "closed" ? "Closed" : "When"]} empty={{ title: tab === "open" ? "No open alerts" : "None", text: tab === "open" ? "New ones show up here and in the bell at the top." : "Nothing here yet.", icon: BellOff }}
        row={(a) => (
          <>
            <td><div className="flex items-center gap-3"><PlatformTile name={a.platform} type={a.type} tip /><div className="min-w-0"><button type="button" onClick={() => setOpen(a.id)} className="block max-w-[24rem] truncate text-left font-medium hover:underline" title={a.title}>{a.title}</button><p className="max-w-[24rem] truncate text-sm text-ink-2" title={a.detail ?? undefined}>{a.detail || a.connection_name}</p></div></div></td>
            <td><Severity value={a.severity} /></td><td className="whitespace-nowrap text-ink-2">{KIND[a.kind] ?? human(a.kind)}</td><td><Who value={a.assigned_to} none="–" /></td><td className="whitespace-nowrap text-ink-2">{ago(tab === "closed" ? a.closed_at : a.created_at)}</td>
          </>)} />
      <PickBar n={picked.length} clear={() => setPicked([])} label="With the chosen alerts">
        {tab === "closed" ? <Button size="sm" look="primary" busy={act.isPending} onClick={() => act.mutate({ ids: picked, action: "reopen" })}>Open again</Button> : <><Button size="sm" look="primary" busy={act.isPending} onClick={() => act.mutate({ ids: picked, action: "close" })}><Check />Close</Button>{tab === "open" && <Button size="sm" look="quiet" onClick={() => act.mutate({ ids: picked, action: "acknowledge" })}><Eye />Mark as seen</Button>}<Button size="sm" look="quiet" onClick={() => setAssign(picked)}><UserCheck />Assign</Button></>}
      </PickBar>
      {assign && <Assign ids={assign} onClose={() => { setAssign(null); setPicked([]); }} />}
      {open && <AlertDrawer id={open} row={shown.rows.find((r) => r.id === open)} onClose={() => setOpen("")} />}
    </Page>
  );
}
function Assign({ ids, now, onClose }: { ids: string[]; now?: string | null; onClose: () => void }) {
  const [who, setWho] = useState(now ?? ""), act = useAlertAct(onClose);
  return <Dialog open onClose={onClose} title={ids.length > 1 ? `Assign ${ids.length} alerts` : "Assign this alert"} footer={<><Button onClick={onClose}>Cancel</Button><Button look="primary" busy={act.isPending} onClick={() => act.mutate({ ids, action: "assign", assigned_to: who })}>Assign</Button></>}><Field label="Person"><PersonSelect value={who} onChange={setWho} none="Nobody" /></Field></Dialog>;
}
function AlertDrawer({ id, row, onClose }: { id: string; row?: Alert; onClose: () => void }) {
  const all = useGet<PageOf<Alert>>(row ? null : "/alerts", { page_size: 100 }), a = row ?? all.data?.data.find((x) => x.id === id), can = useCan(), person = usePerson(), act = useAlertAct(onClose), [assign, setAssign] = useState(false), [finding, setFinding] = useState(""), [tab, setTab] = useState("controls");
  const rec = useGet<Rec>(a?.subject_id ? `/records/${a.subject_id}` : null, undefined, { keep: false }).data;
  if (finding) return <FindingDrawer id={finding} onClose={() => setFinding("")} />;
  const go = !a ? null : a.kind === "critical_finding" && a.ref_id ? <Button look="primary" onClick={() => setFinding(a.ref_id!)}>See how to fix it</Button> : a.kind === "exposed_secret" ? <LinkButton look="primary" href="/exposure">Open exposed secrets</LinkButton> : a.kind === "anomaly" && a.subject_id ? <LinkButton look="primary" href={`/behaviour/${a.subject_id}`}>See what is unusual</LinkButton> : a.kind === "sync_failed" && a.connection_id ? <LinkButton look="primary" href={`/integrations/${a.connection_id}`}>Open the connection</LinkButton> : null;
  return (
    <>
      <Dialog open side onClose={onClose} face={a && <PlatformTile name={a.platform} type={a.type} className="size-12" />} title={a?.title ?? "Alert"} tools={a && can("write") && <Button size="sm" look="quiet" onClick={() => setAssign(true)}><UserCheck />Assign</Button>}
        footer={a && <>{can("write") && (a.status === "closed" ? <Button onClick={() => act.mutate({ ids: [a.id], action: "reopen" })}>Open again</Button> : <><Button busy={act.isPending} onClick={() => act.mutate({ ids: [a.id], action: "close" })}><Check />Close</Button>{a.status === "open" && <Button onClick={() => act.mutate({ ids: [a.id], action: "acknowledge" })}><Eye />Mark as seen</Button>}</>)}{go}</>}>
        {!a ? all.data ? <p className="text-ink-2">This alert is not there any more.</p> : <Loading rows={5} className="p-0" /> : (
          <>
            <Rows className="gap-y-5 sm:grid-cols-[11rem_1fr]" items={[
              ["Severity", <Severity key="s" value={a.severity} />, WarningIcon], ["Status", <Status key="t" value={a.status} />, SpinnerIcon], ["Kind", KIND[a.kind] ?? human(a.kind), FolderSimpleIcon],
              ...(a.subject_id ? [["About", <span key="a" className="flex items-center gap-2.5"><PlatformTile name={a.platform} type={a.type} className="size-7" /><Link href={`/records/${a.subject_id}`} className="min-w-0 break-words font-medium hover:underline">{a.subject_name}</Link></span>, IdentificationBadgeIcon] as Row, ["Type", <TypeTag key="ty" type={a.type} platform={a.platform} />, FolderSimpleIcon] as Row] : []),
              ...(a.connection_id ? [["Connection", <Link key="c" href={`/integrations/${a.connection_id}`} className="hover:underline">{a.connection_name}</Link>, PlugsConnectedIcon] as Row] : []), ...(a.score !== null ? [["Score", <Score key="sc" value={a.score} />, ChartLineUpIcon] as Row] : []),
              ["Owner", <Owner key="ow" team={a.owner_team} />, UsersIcon], ["Assigned to", <Who key="w" value={a.assigned_to} />, UserIcon], ["When", dateTime(a.created_at), CalendarBlankIcon], ...(a.closed_at ? [["Closed", `${dateTime(a.closed_at)}${a.closed_by === "system" ? ", by itself because it was fixed" : `, by ${person(a.closed_by)}`}`, CheckCircleIcon] as Row] : []),
            ]} />
            {a.detail && <Said>{a.detail}</Said>}
            {rec && <><Tabs label="More about it" value={tab} onChange={setTab} className="-mx-4 mt-8 px-4 sm:-mx-7 sm:px-7" items={[{ key: "controls", label: "To fix", count: rec.checks.filter((c) => c.status === "fail").length }, { key: "links", label: "Access", count: rec.counts.uses + rec.counts.used_by }]} /><div className="mt-5">{tab === "controls" ? <Checks items={rec.checks} compact /> : <Links id={rec.id} compact />}</div><LinkButton className="mt-6" size="sm" href={`/records/${rec.id}`}><ArrowSquareOutIcon />Open full page</LinkButton></>}
          </>
        )}
      </Dialog>
      {assign && a && <Assign ids={[a.id]} now={a.assigned_to} onClose={() => setAssign(false)} />}
    </>
  );
}
