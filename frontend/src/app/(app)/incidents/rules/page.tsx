"use client";
import { BellRingingIcon, CalendarBlankIcon, CheckCircleIcon, CrosshairIcon, FingerprintIcon, HashIcon, LightningIcon, NoteIcon, PauseCircleIcon, ShieldCheckIcon, ShieldWarningIcon, SirenIcon, UserIcon, WarningIcon } from "@phosphor-icons/react";
import { Check, Pause, RotateCcw, ShieldCheck, StickyNote, UserPlus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";
import { ago, date, dateTime, human, inDays, isoDay, plural } from "@/lib/format";
import { useAct, useCan, useGet, useNames } from "@/lib/hooks";
import type { Trigger, TriggerCounts, TriggerFull } from "@/lib/types";
import { PlatformTile } from "@/components/brand";
import { PersonSelect, Said, Steps } from "@/components/finding";
import { Priority, STAGE, Technique } from "@/components/incident";
import { useDetectionFilters } from "@/components/incident-tables";
import { Severity, Status, Who } from "@/components/labels";
import { FilterBar, ListTable, PickBar, useList, usePicked } from "@/components/lists";
import { Choices } from "@/components/stats";
import { Badge, Button, Dialog, Field, Input, Load, Note, Page, Rows, Textarea, type Row } from "@/components/ui";

type Do = "close" | "accept" | "pause" | "assign" | "note" | "reopen";
export default function Rules() {
  const f = useDetectionFilters(), n = useNames(), may = useCan()("write"), [open, setOpen] = useState(""), [ask, setAsk] = useState<{ ids: string[]; act: Do } | null>(null);
  const list = useList<Trigger, TriggerCounts>("/incidents/rules", { fields: [{ key: "status", label: "Show", options: [] }, f.severity, f.platform, { key: "incident", label: "Incident", options: [["with", "Part of one"], ["without", "In none"]] }, { many: true, key: "identity_class", label: "Whose", options: [["HI", "People"], ["NHI", "Machine identities"]] }, { key: "days", label: "Period", options: [["1", "Today"], ["7", "7 days"], ["30", "30 days"]] }] });
  const c = list.counts, status = list.params.get("status") || "open", alone = list.params.get("incident") === "without", crit = list.params.get("severity") === "critical", on = status !== "open" ? status : alone && !crit ? "alone" : crit && !alone ? "critical" : alone ? "" : "open", own = (list.q.data as { own_list?: boolean } | undefined)?.own_list !== false, can = may && own;
  const [picked, setPicked] = usePicked(list.key);
  return (
    <Page wide title="Rules triggered" about="What your threat detection fired on. The same rule on the same account is one entry, however often it fired.">
      <Choices label="Rules triggered" on={on} items={[
        { key: "open", label: "Open", value: c?.open ?? "–", icon: LightningIcon, note: "Still firing or not decided", href: "/incidents/rules" }, { key: "critical", label: "Critical", value: c?.critical ?? "–", icon: SirenIcon, note: "Highest severity", href: "/incidents/rules?severity=critical", hot: Boolean(c?.critical) },
        { key: "alone", label: "In no incident", value: c?.alone ?? "–", icon: BellRingingIcon, note: "Nobody sees these elsewhere", href: "/incidents/rules?incident=without" },
        { key: "resolved", label: "Resolved", value: c?.resolved ?? "–", icon: CheckCircleIcon, note: "Closed by a person", href: "/incidents/rules?status=resolved" }, { key: "accepted", label: "Accepted", value: c ? c.accepted : "–", icon: ShieldCheckIcon, note: c?.paused ? `And ${c.paused} paused` : "Known and allowed", href: "/incidents/rules?status=accepted" }]} />
      {!own && <Note className="mb-4">This list is worked out from the events. Closing, accepting and assigning need the findings table of your threat detection.</Note>}
      <FilterBar list={list} placeholder="Rule, account or machine" extra={Boolean(c?.paused) && <Button look="quiet" onClick={() => list.set({ status: status === "paused" ? "" : "paused" })}>{status === "paused" ? "Back to open" : `Paused (${c?.paused})`}</Button>} />
      <ListTable<Trigger> list={list} id={(r) => r.id} name={(r) => r.rule_name} label="Rules triggered" picked={can ? picked : undefined} onPick={setPicked} head={["Rule", "Severity", "On", { label: "Fired", cut: 2 }, { label: "Incident", cut: 3 }, { label: "Assigned to", cut: 1 }, "Last time"]} empty={{ title: "None", text: status === "open" ? "Nothing fired that is still open." : "Nothing here yet.", icon: ShieldCheck }}
        row={(r) => (
          <>
            <td><div className="flex items-center gap-3"><PlatformTile name={r.platform} tip /><div className="min-w-0"><button type="button" onClick={() => setOpen(r.id)} className="block max-w-80 truncate text-left font-medium hover:underline">{r.rule_name}</button><p className="truncate text-sm text-ink-2"><span className="num">{r.rule_id}</span>{r.category && `, ${r.category}`}</p></div></div></td><td><Severity value={r.severity} /></td>
            <td><span className="block max-w-48 truncate">{r.subject ?? "–"}</span></td><td className="whitespace-nowrap">{plural(r.times, "time")}</td><td>{r.incident_ids.length ? <Link href={`/incidents/${r.incident_ids[0]}`} className="num whitespace-nowrap hover:underline">{r.incident_ids[0]}{r.incident_ids.length > 1 && ` +${r.incident_ids.length - 1}`}</Link> : <span className="text-ink-3">In none</span>}</td><td><Who value={r.assigned_to} none="Nobody" /></td><td className="whitespace-nowrap text-ink-2">{ago(r.last_at)}</td>
          </>)} />
      <PickBar n={picked.length} clear={() => setPicked([])} label="With the chosen entries">{status === "open" ? <><Button size="sm" look="primary" onClick={() => setAsk({ ids: picked, act: "close" })}><Check />Close</Button><Button size="sm" look="quiet" onClick={() => setAsk({ ids: picked, act: "assign" })}><UserPlus />Assign</Button><Button size="sm" look="quiet" onClick={() => setAsk({ ids: picked, act: "accept" })}><ShieldCheck />Accept</Button><Button size="sm" look="quiet" onClick={() => setAsk({ ids: picked, act: "pause" })}><Pause />Pause</Button></> : <Button size="sm" look="primary" onClick={() => setAsk({ ids: picked, act: "reopen" })}><RotateCcw />Open again</Button>}</PickBar>
      {open && !ask && <One id={open} name={list.rows.find((r) => r.id === open)?.rule_name ?? ""} can={may} platform={n.platform} onClose={() => setOpen("")} ask={(act) => setAsk({ ids: [open], act })} />}
      {ask && <Act {...ask} onClose={(done) => { setAsk(null); if (done) { setPicked([]); if (ask.act !== "note" && ask.act !== "assign") setOpen(""); } }} />}
    </Page>
  );
}
function One({ id, name, can, platform, onClose, ask }: { id: string; name: string; can: boolean; platform: (k: string) => string; onClose: () => void; ask: (a: Do) => void }) {
  const q = useGet<TriggerFull>(`/incidents/rules/${id}`), d = q.data, act = can && d?.can_change, ev = (d?.evidence ?? {}) as { mitre_id?: string; technique?: string; command?: string; detail?: string }, e = d?.entities, on = [e?.from && e.to && e.from !== e.to ? `${e.from} → ${e.to}` : e?.to ?? e?.from, e?.target, e?.ip].filter(Boolean).join(", ");
  const fix = (d?.fix ?? "").split(/\n+/).map((x) => x.replace(/^\s*(\d+[.)]|[-*•])\s*/, "").trim()).filter(Boolean);
  return (
    <Dialog open side onClose={onClose} face={d && <PlatformTile name={d.platform} className="size-12" />} title={d?.rule_name ?? name} about={d && `${platform(d.platform)}${d.category ? `, ${d.category.replace(/^[^:]+: /, "")}` : ""}`}
      footer={act && (d.status === "open" ? <><Button onClick={() => ask("note")}><StickyNote />Note</Button><Button onClick={() => ask("assign")}>Assign</Button><Button onClick={() => ask("pause")}>Pause</Button><Button onClick={() => ask("accept")}>Accept</Button><Button look="primary" onClick={() => ask("close")}><Check />Close</Button></> : <Button look="primary" onClick={() => ask("reopen")}><RotateCcw />Open again</Button>)}>
      <Load q={q}>{(d) => (
        <>
          <p className="mb-5 flex flex-wrap items-center gap-2.5"><Severity value={d.severity} /><Status value={d.status} label={d.status === "resolved" ? "Closed" : d.status === "accepted" ? "Accepted" : undefined} />{d.until && d.status === "paused" && <span className="text-sm text-ink-2">until {date(d.until)}</span>}</p>
          {d.description && <p>{d.description}</p>}
          {d.risk && <p className="mt-2 text-ink-2">{d.risk}</p>}
          <Rows className="mt-7 gap-y-5 sm:grid-cols-[11rem_1fr]" items={[
            ["On", d.subject && <span key="s" className="flex flex-wrap items-center gap-2">{d.record ? <Link href={`/records/${d.record.id}`} className="break-all font-medium hover:underline">{d.subject}</Link> : <span className="break-all">{d.subject}</span>}{d.subject_type && <Badge>{human(d.subject_type)}</Badge>}{d.record?.is_privileged && <Badge tone="bad">Administrator</Badge>}</span>, UserIcon],
            ...(on ? [["Where", on, FingerprintIcon] as Row] : []), ...(ev.mitre_id ? [["Technique", <span key="t"><Technique a={{ mitre_id: ev.mitre_id, technique: ev.technique ?? null }} />{d.stage && <span className="block text-sm text-ink-2">{STAGE[d.stage]?.[0]}</span>}</span>, CrosshairIcon] as Row] : []),
            ["Fired", `${plural(d.times, "time")}, first ${dateTime(d.first_at)}, last ${dateTime(d.last_at)}`, CalendarBlankIcon], ["Rule", <code key="r" className="text-sm">{d.rule_id}</code>, HashIcon],
            ["Incidents", d.incidents.length ? <ul key="i" className="space-y-2">{d.incidents.map((x) => <li key={x.id} className="flex items-start gap-2.5"><Priority value={x.priority} /><Link href={`/incidents/${x.id}`} className="hover:underline">{x.title}</Link></li>)}</ul> : "It became part of none", ShieldWarningIcon],
            ...(d.affected_count ? [["Affected", plural(d.affected_count, "other object"), WarningIcon] as Row] : []), ...(d.can_change ? [["Assigned to", <Who key="w" value={d.assigned_to} />, UserIcon] as Row] : []), ...(d.accepted_reason ? [["Accepted because", d.accepted_reason, PauseCircleIcon] as Row] : []), ...(d.notes ? [["Notes", <span key="n" className="whitespace-pre-line">{d.notes}</span>, NoteIcon] as Row] : []),
          ]} />
          {ev.command && <Said><code className="break-all text-sm">{ev.command}</code></Said>}
          {fix.length > 0 && <><h3 className="mb-4 mt-8 text-md">What to do</h3><Steps steps={fix.map((title) => ({ title }))} /></>}
        </>)}</Load>
    </Dialog>
  );
}
/** What a person decides about an entry. It is written into the findings of the threat detection. */
function Act({ ids, act, onClose }: { ids: string[]; act: Do; onClose: (done?: boolean) => void }) {
  const [text, setText] = useState(""), [who, setWho] = useState(""), [until, setUntil] = useState(inDays(30)), many = plural(ids.length, "entry", "entries");
  const W: Record<Do, [title: string, about: string, yes: string, done: string]> = { close: [`Close ${many}`, "It leaves the open list and stays in the record.", "Close", "Closed"], accept: [`Accept ${many}`, "Known and allowed. It stays in the record with your reason.", "Accept", "Accepted"], pause: [`Pause ${many}`, "It comes back on the day you choose.", "Pause", "Paused"], assign: [`Assign ${many}`, "One person who looks at it.", "Assign", who ? "Assigned" : "Nobody assigned"], note: ["Add a note", "Everybody who opens this entry sees it.", "Add", "Note added"], reopen: [`Open ${many} again`, "It goes back to the open list.", "Open again", "Open again"] };
  const save = useAct(() => api.post("/incidents/rules/actions", { ids, action: act, note: text, ...(act === "assign" && { assigned_to: who }), ...(act === "pause" && { until: new Date(`${until}T12:00:00`).toISOString() }) }), { done: W[act][3], then: () => onClose(true) });
  return (
    <Dialog open onClose={() => onClose()} title={W[act][0]} about={W[act][1]} footer={<><Button onClick={() => onClose()}>Cancel</Button><Button look="primary" busy={save.isPending} disabled={(act === "accept" || act === "note") && !text.trim()} onClick={() => save.mutate()}>{W[act][2]}</Button></>}>
      {act === "assign" ? <Field label="Person"><PersonSelect value={who} onChange={setWho} /></Field> : act === "pause" ? <Field label="Until"><Input type="date" min={inDays(1)} max={isoDay(new Date(new Date().getTime() + 364 * 864e5))} value={until} onChange={(e) => setUntil(e.target.value)} /></Field> : act === "accept" || act === "note" ? <Field label={act === "note" ? "Note" : "Why"}><Textarea rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} /></Field> : null}
    </Dialog>
  );
}
