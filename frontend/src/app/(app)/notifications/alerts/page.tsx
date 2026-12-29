"use client";
import { ArrowSquareOutIcon, BellIcon, CalendarBlankIcon, ChartLineUpIcon, CheckCircleIcon, FolderSimpleIcon, IdentificationBadgeIcon, PlugsConnectedIcon, SirenIcon, SpinnerIcon, UserIcon, UsersIcon, WarningIcon } from "@phosphor-icons/react";
import { BellOff, Check, Eye, FlaskConical, UserCheck } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { ago, country, dateTime, human, int } from "@/lib/format";
import { useAct, useCan, useGet, useParam } from "@/lib/hooks";
import type { Alert, AlertCounts, AlertFull, Anomaly, PageOf } from "@/lib/types";
import { Evidence } from "@/components/anomaly";
import { PlatformTile } from "@/components/brand";
import { FindingDrawer, PersonSelect, Said } from "@/components/finding";
import { Owner, Score, Severity, SEVS, Status, TypeTag, usePerson, Who } from "@/components/labels";
import { FilterBar, ListTable, PickBar, useList, usePicked } from "@/components/lists";
import { Calls, Checks, Links } from "@/components/record";
import { StatRow } from "@/components/stats";
import { useTrends } from "@/components/trends";
import { Fresh } from "@/components/watch";
import { Button, Dialog, Field, LinkButton, Loading, Note, Page, Rows, Tabs, type Row } from "@/components/ui";
import type { Rec } from "@/lib/types";

const KIND: Record<string, string> = { critical_finding: "New critical finding", exposed_secret: "Secret in source code", anomaly: "Unusual behaviour", activity: "Sign-ins and changes", score_drop: "Score fell", expiring: "Expires soon", sync_failed: "Cannot be read" };
const useAlertAct = (then?: () => void) => useAct((v: { ids: string[]; action: string; assigned_to?: string }) => api.post("/alerts/actions", v), { done: (_, v) => ({ acknowledge: "Marked as seen", close: "Closed", reopen: "Open again", assign: v.assigned_to ? "Assigned" : "Nobody assigned" })[v.action] ?? "Done", then });

export default function Alerts() {
  const [names, setNames] = useState<[string, string][]>([]), move = useTrends(), can = useCan(), [open, setOpen] = useParam("open"), list = useList<Alert, AlertCounts>("/alerts", { tally: (c) => ({ status: { "": c.open, acknowledged: c.acknowledged, closed: c.closed, trial: c.trial }, kind: c.kinds, rule: Object.fromEntries(c.rules.map((r) => [r.id, r.n])) }), fields: [{ key: "status", label: "Status", first: "Open", options: [["acknowledged", "Seen"], ["closed", "Closed"], ["trial", "On trial"]], send: (v) => (v === "trial" ? { mode: "trial", status: undefined } : { status: v }) }, { key: "about", label: "Who", options: [["app", "Apps and machines"], ["user", "People"]] }, { many: true, key: "kind", label: "Kind", options: Object.entries(KIND) }, { many: true, key: "severity", label: "Severity", options: SEVS.map((s) => [s, human(s)]) }, { key: "mine", param: "assigned_to", label: "Assigned to", options: [["me", "Me"]] }, { many: true, key: "rule", param: "rule_id", label: "Raised by", options: names }], fixed: { status: "open" }, every: 60_000 });
  const tab = list.params.get("status") ?? "open", c = list.counts, trial = tab === "trial", [picked, setPicked] = usePicked(list.key), act = useAlertAct(() => setPicked([])), [assign, setAssign] = useState<string[] | null>(null);
  const whose = (k: "app" | "user") => Object.values(c?.open_by[k] ?? {}).reduce((a, b) => a + b, 0);
  const seen = useAct(() => api.post("/alerts/seen", {}), { quiet: true }), mark = seen.mutate;
  useEffect(() => { mark(); }, [mark]);
  // what can be chosen under "Raised by" comes with the list itself
  const rules = c?.rules.map((r) => [r.id, r.title] as [string, string]);
  if (rules && JSON.stringify(rules) !== JSON.stringify(names)) setNames(rules);
  return (
    <Page wide title="Alerts" about="What changed for the worse, as it happens. Alerts about something that is fixed close by themselves.">
      <Fresh />
      <StatRow label="Alerts in numbers" items={[{ key: "o", label: "Open", value: c?.open ?? "–", icon: BellIcon, note: c ? `${int(whose("app"))} on apps, ${int(whose("user"))} on people` : "", ...move("alerts", "down") }, { key: "c", label: "Critical", value: c?.critical ?? "–", icon: SirenIcon, note: "Look at these now", href: "/notifications/alerts?severity=critical" }, { key: "h", label: "High", value: c?.high ?? "–", icon: WarningIcon, note: "Look at these today", href: "/notifications/alerts?severity=high" }, { key: "x", label: "Closed", value: c?.closed ?? "–", icon: CheckCircleIcon, note: "", href: "/notifications/alerts?status=closed" }]} />
      <FilterBar list={list} placeholder="Name or words" />
      {trial && <Note icon={FlaskConical} className="mb-4">These come from identities the monitor has learned but not proved yet. They ask for nothing and are not counted as alerts.</Note>}
      <ListTable<Alert> list={list} id={(r) => r.id} name={(r) => r.title} label="Alerts" picked={can("write") && !trial ? picked : undefined} onPick={setPicked} head={["Alert", "Severity", { label: "Kind", cut: 2 }, { label: "Assigned to", cut: 1 }, tab === "closed" ? "Closed" : "When"]} empty={{ title: tab === "open" ? "No open alerts" : "None", text: tab === "open" ? "New ones show up here and in the bell at the top." : "Nothing here yet.", icon: BellOff }}
        row={(a) => (
          <>
            <td><div className="flex items-center gap-3"><PlatformTile name={a.platform} type={a.type} tip /><div className="min-w-0"><button type="button" onClick={() => setOpen(a.id)} className="block max-w-[24rem] truncate text-left font-medium hover:underline" title={a.title}>{a.title}</button><p className="max-w-[24rem] truncate text-sm text-ink-2" title={a.detail ?? undefined}>{a.detail || a.rule_title || a.connection_name}</p></div></div></td>
            <td><Severity value={a.severity} /></td><td className="whitespace-nowrap text-ink-2">{KIND[a.kind] ?? human(a.kind)}</td><td><Who value={a.assigned_to} none="–" /></td><td className="whitespace-nowrap text-ink-2">{ago(tab === "closed" ? a.closed_at : a.last_at ?? a.created_at)}</td>
          </>)} />
      <PickBar n={picked.length} clear={() => setPicked([])} label="With the chosen alerts">
        {tab === "closed" ? <Button size="sm" look="primary" busy={act.isPending} onClick={() => act.mutate({ ids: picked, action: "reopen" })}>Open again</Button> : <><Button size="sm" look="primary" busy={act.isPending} onClick={() => act.mutate({ ids: picked, action: "close" })}><Check />Close</Button>{tab === "open" && <Button size="sm" look="quiet" onClick={() => act.mutate({ ids: picked, action: "acknowledge" })}><Eye />Mark as seen</Button>}<Button size="sm" look="quiet" onClick={() => setAssign(picked)}><UserCheck />Assign</Button></>}
      </PickBar>
      {assign && <Assign ids={assign} onClose={() => { setAssign(null); setPicked([]); }} />}
      {open && <AlertDrawer id={open} row={list.rows.find((r) => r.id === open)} onClose={() => setOpen("")} />}
    </Page>
  );
}
function Assign({ ids, now, onClose }: { ids: string[]; now?: string | null; onClose: () => void }) {
  const [who, setWho] = useState(now ?? ""), act = useAlertAct(onClose);
  return <Dialog open onClose={onClose} title={ids.length > 1 ? `Assign ${ids.length} alerts` : "Assign this alert"} footer={<><Button onClick={onClose}>Cancel</Button><Button look="primary" busy={act.isPending} onClick={() => act.mutate({ ids, action: "assign", assigned_to: who })}>Assign</Button></>}><Field label="Person"><PersonSelect value={who} onChange={setWho} none="Nobody" /></Field></Dialog>;
}
/** What a fixed watch wrote down when it raised the alert, in words. What was learned is shown as usual against now instead. */
const facts = (a?: AlertFull): [string, string][] => Object.entries(a?.kind === "activity" ? a.evidence ?? {} : {}).filter(([k, v]) => k !== "kind" && v !== null && typeof v !== "object" || Array.isArray(v)).map(([k, v]) => [human(k.replace(/_km$/, "")), Array.isArray(v) ? v.map((x) => (/countr/.test(k) ? country(String(x)) : String(x))).join(", ") : typeof v === "number" ? `${int(v)}${k.endsWith("_km") ? " km" : ""}` : typeof v === "boolean" ? (v ? "Yes" : "No") : String(v)]);
function AlertDrawer({ id, row, onClose }: { id: string; row?: Alert; onClose: () => void }) {
  const q = useGet<AlertFull>(`/alerts/${encodeURIComponent(id)}`, undefined, { keep: false }), full = q.data, a = full ?? row, can = useCan(), person = usePerson(), act = useAlertAct(onClose), [assign, setAssign] = useState(false), [finding, setFinding] = useState(""), [more, setMore] = useState(false), [picked, setTab] = useState(""), events = full?.events ?? [], tab = picked || (events.length ? "events" : "guardrails"), trial = full?.mode === "trial";
  const odds = useGet<PageOf<Anomaly>>(a?.kind === "anomaly" && a.subject_id && full ? "/anomalies" : null, { principal_id: a?.subject_id ?? undefined, page_size: 100, mode: trial ? "trial" : undefined }, { keep: false }).data?.data.filter((x) => x.id === id || x.id === a?.ref_id) ?? [];
  const rec = useGet<Rec>(a?.subject_id ? `/records/${a.subject_id}` : null, undefined, { keep: false }).data;
  if (finding) return <FindingDrawer id={finding} onClose={() => setFinding("")} />;
  const go = !a ? null : a.kind === "critical_finding" && a.ref_id ? <Button look="primary" onClick={() => setFinding(a.ref_id!)}>See how to fix it</Button> : a.kind === "exposed_secret" ? <LinkButton look="primary" href="/exposure">Open credential exposure</LinkButton> : a.kind === "anomaly" && a.subject_id ? <LinkButton look="primary" href={`/genome?show=unusual&who=${a.subject_id}${trial ? "&state=trial" : ""}`}>See all that is unusual</LinkButton> : a.kind === "sync_failed" && a.connection_id ? <LinkButton look="primary" href={`/integrations/${a.connection_id}`}>Open the connection</LinkButton> : null;
  return (
    <>
      <Dialog open side onClose={onClose} face={a && <PlatformTile name={a.platform} type={a.type} className="size-12" />} title={a?.title ?? "Alert"} tools={a && can("write") && !trial && <Button size="sm" look="quiet" onClick={() => setAssign(true)}><UserCheck />Assign</Button>}
        footer={a && <>{can("write") && !trial && (a.status === "closed" ? <Button onClick={() => act.mutate({ ids: [a.id], action: "reopen" })}>Open again</Button> : <><Button busy={act.isPending} onClick={() => act.mutate({ ids: [a.id], action: "close" })}><Check />Close</Button>{a.status === "open" && <Button onClick={() => act.mutate({ ids: [a.id], action: "acknowledge" })}><Eye />Mark as seen</Button>}</>)}{go}</>}>
        {!a ? q.error ? <p className="text-ink-2">This alert is not there any more.</p> : <Loading rows={5} className="p-0" /> : (
          <>
            {/* what happened comes first, then what is known about it */}
            <div className="mb-7 space-y-4 empty:hidden">
            {a.detail && <Said className="mt-0">{a.detail}</Said>}
            {odds.length > 0 && <div className="overflow-hidden rounded-lg border"><Evidence items={odds.map((x) => ({ ...x, rule_about: null }))} trial={trial} /></div>}
            {facts(full).length > 0 && <section className="rounded-lg border"><h3 className="border-b bg-soft px-4 py-2.5 font-medium">What was found</h3><dl className="divide-y px-4">{facts(full).map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-2.5"><dt className="shrink-0 text-ink-2">{k}</dt><dd className="min-w-0 wrap-anywhere text-right">{v}</dd></div>)}</dl></section>}
            </div>
            <Rows className="gap-y-5 sm:grid-cols-[11rem_1fr]" items={[
              ["Severity", <Severity key="s" value={a.severity} />, WarningIcon], ["Status", <Status key="t" value={a.status} />, SpinnerIcon], ["Kind", KIND[a.kind] ?? human(a.kind), FolderSimpleIcon],
              ...(a.rule_title ? [["Raised by", <span key="r">{a.rule_title}{full?.rule_about && <span className="block text-sm text-ink-2">{full.rule_about}</span>}</span>, SirenIcon] as Row] : []),
              ...(a.subject_id ? [["About", <span key="a" className="flex items-center gap-2.5"><PlatformTile name={a.platform} type={a.type} className="size-7" /><Link href={`/records/${a.subject_id}`} className="min-w-0 break-words font-medium hover:underline">{a.subject_name}</Link></span>, IdentificationBadgeIcon] as Row, ["Type", <TypeTag key="ty" type={a.type} platform={a.platform} />, FolderSimpleIcon] as Row] : []),
              ...(a.connection_id ? [["Connection", <Link key="c" href={`/integrations/${a.connection_id}`} className="hover:underline">{a.connection_name}</Link>, PlugsConnectedIcon] as Row] : []), ...(a.score !== null ? [["Score", <Score key="sc" value={a.score} />, ChartLineUpIcon] as Row] : []),
              ["Owner", <Owner key="ow" team={a.owner_team} />, UsersIcon], ["Assigned to", <Who key="w" value={a.assigned_to} />, UserIcon], ["When", a.last_at && a.last_at !== a.created_at ? `${dateTime(a.created_at)} to ${dateTime(a.last_at)}` : dateTime(a.created_at), CalendarBlankIcon], ...(a.closed_at ? [["Closed", `${dateTime(a.closed_at)}${a.closed_by === "system" ? ", by itself because it was fixed" : `, by ${person(a.closed_by)}`}`, CheckCircleIcon] as Row] : []),
            ]} />
            {(rec || events.length > 0) && <><Tabs label="More about it" value={tab} onChange={setTab} className="-mx-4 mt-8 px-4 sm:-mx-7 sm:px-7" items={[...(events.length ? [{ key: "events", label: "Events", count: a.event_count }] : []), ...(rec ? [{ key: "guardrails", label: "To fix", count: rec.checks.filter((c) => c.status === "fail").length }, { key: "links", label: "Access", count: rec.counts.uses + rec.counts.used_by }] : [])]} /><div className="mt-5">{tab === "events" ? <><Calls rows={more ? events : events.slice(0, 8)} />{events.length > 8 && !more && <Button size="sm" className="mt-4" onClick={() => setMore(true)}>Show {events.length < a.event_count ? `the last ${events.length}` : `all ${events.length}`}</Button>}</> : !rec ? null : tab === "guardrails" ? <Checks items={rec.checks} compact /> : <Links id={rec.id} compact />}</div>{rec && <LinkButton className="mt-6" size="sm" href={`/records/${rec.id}`}><ArrowSquareOutIcon />Open full page</LinkButton>}</>}
          </>
        )}
      </Dialog>
      {assign && a && <Assign ids={[a.id]} now={a.assigned_to} onClose={() => setAssign(false)} />}
    </>
  );
}
