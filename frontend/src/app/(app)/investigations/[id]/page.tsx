"use client";
import { PlatformTile } from "@/components/brand";
import { ArrowRightIcon, BookmarkSimpleIcon, CalendarBlankIcon, ClockIcon, GlobeSimpleIcon, PencilSimpleIcon, ProhibitIcon, PulseIcon, ScalesIcon, SirenIcon, StackIcon, UserIcon, WarningDiamondIcon, WarningIcon, type Icon } from "@phosphor-icons/react";
import { AlertTriangle, Bookmark, Lock, PencilLine, Plus, StickyNote, Wrench } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { ago, country, date, dateTime, dayMonth, human, int, plural, time } from "@/lib/format";
import { useAct, useCan, useGet, useNames, useParam } from "@/lib/hooks";
import type { CaseFull } from "@/lib/types";
import { IdentityPicker } from "@/components/case-form";
import { PersonSelect } from "@/components/finding";
import { Score, Severity, Status, Thing, TypeTag, usePerson, VERDICT, Who } from "@/components/labels";
import { Stats } from "@/components/stats";
import { Way } from "@/components/way";
import { SENSE } from "@/components/record";
import { Avatar, Badge, Button, Dialog, Empty, Field, LinkButton, Load, Page, Panel, Rows, Segmented, Select, Table, Tabs, Tag, Textarea, Tile } from "@/components/ui";

const KIND: Record<string, [string, number, Icon]> = { alert: ["Alert", 25, SirenIcon], anomaly: ["Unusual", 62, PulseIcon], change: ["Change", 262, PencilSimpleIcon], refused: ["Refused", 25, ProhibitIcon], denied: ["Refused", 25, ProhibitIcon], event: ["Call", 220, ArrowRightIcon], write: ["Call that changed something", 300, PencilSimpleIcon], finding: ["Finding", 340, WarningDiamondIcon] };
export default function CasePage() {
  const { id } = useParams<{ id: string }>(), q = useGet<CaseFull>(`/investigations/${id}`, undefined, { keep: false });
  return <Load q={q} page>{(c) => <View c={c} />}</Load>;
}
function View({ c }: { c: CaseFull }) {
  const can = useCan()("write"), n = useNames(), person = usePerson(), [tab, setTab] = useParam("tab", "timeline"), [close, setClose] = useState(false), [edit, setEdit] = useState(false), [more, setMore] = useState(false), [pin, setPin] = useState<{ id: string; title: string } | null>(null);
  const patch = useAct((v: Record<string, unknown>) => api.patch(`/investigations/${c.id}`, v), { done: "Saved", then: () => { setClose(false); setEdit(false); } }), open = c.status !== "closed", fresh = c.addresses.filter((a) => a.is_new).length, odd = c.subjects.reduce((k, x) => k + x.anomalies, 0), calls = c.subjects.reduce((k, x) => k + x.events, 0), tender = c.reach.filter((r) => r.sensitivity === "restricted" || r.sensitivity === "confidential").length;
  return (
    <Page wide back={{ href: "/investigations", label: "Threat investigation" }} face={c.subjects[0] && <PlatformTile name={c.subjects[0].platform} type={c.subjects[0].type} className="size-12" />} title={c.title} about={<span className="flex flex-wrap items-center gap-3"><span>Number {c.number}</span><Severity value={c.severity} /><Status value={c.status} />{c.verdict && <Badge>{VERDICT[c.verdict]}</Badge>}</span>}
      actions={can && (open ? <><Button onClick={() => setEdit(true)}><PencilLine />Edit</Button>{c.status === "open" && <Button busy={patch.isPending} onClick={() => patch.mutate({ status: "contained" })}><Lock />Contained</Button>}<Button look="primary" onClick={() => setClose(true)}>Close with a result</Button></> : <Button onClick={() => patch.mutate({ status: "open" })}>Open again</Button>)}>
      <Way stops={[{ name: "Look into it", note: `Opened ${dayMonth(c.created_at)} by ${person(c.created_by)}` }, { name: "Stop the damage", note: c.status === "contained" ? "Contained" : c.status === "closed" ? "Done" : "On the platform itself" }, { name: "Close with a result", note: c.verdict ? VERDICT[c.verdict] : "Real, expected or a mistake" }]} now={c.status === "closed" ? 3 : c.status === "contained" ? 2 : 0} />
      <Stats className="mb-5" label="What is known" items={[
        { key: "w", label: "Unusual", icon: PulseIcon, value: odd, note: `Among ${plural(calls, "call")}` },
        { key: "a", label: "New addresses", icon: GlobeSimpleIcon, value: fresh, note: `Of ${c.addresses.length} that were used` },
        { key: "r", label: "Could reach", icon: StackIcon, value: c.reach.length, note: tender ? `${tender} with sensitive data` : "Nothing marked as sensitive" },
        { key: "p", label: "Kept as proof", icon: BookmarkSimpleIcon, value: c.notes.filter((x) => x.kind === "evidence").length, note: plural(c.notes.length, "note") }]} />
      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0">
          <Tabs label="Parts of the investigation" value={tab} onChange={setTab} className="mb-4" items={[{ key: "timeline", label: "Timeline", count: c.timeline.length }, { key: "who", label: "Identities", count: c.subjects.length }, { key: "where", label: "Addresses", count: c.addresses.length }, { key: "reach", label: "Could reach", count: c.reach.length }, { key: "notes", label: "Notes and proof", count: c.notes.length }]} />
          {tab === "timeline" && <Timeline c={c} keep={can && open ? (e) => setPin({ id: e.id, title: `${e.title}${e.detail ? `: ${e.detail}` : ""}` }) : undefined} />}
          {tab === "who" && <Panel title={plural(c.subjects.length, "identity", "identities")} actions={can && open && <Button size="sm" onClick={() => setMore(true)}><Plus />Add</Button>} body="p-0"><Table label="Identities" head={["Identity", { label: "Type", cut: 2 }, "Score", "Calls", "Unusual", { label: "Last used", cut: 1 }, ""]}>{c.subjects.map((s) => <tr key={s.id}><td><Thing id={s.id} name={s.name} platform={s.platform} type={s.type} line={s.owner_team ?? "Nobody owns it"} slim /></td><td><span className="flex flex-wrap gap-1.5"><TypeTag type={s.type} platform={s.platform} />{s.is_privileged && <Badge tone="bad">Administrator</Badge>}</span></td><td><Score value={s.score} /></td><td className="num"><Link href={`/activity?identity=${s.id}&window=30d`} className="hover:underline">{int(s.events)}</Link></td><td className="num"><Link href={`/genome/${s.id}`} className="hover:underline">{s.anomalies || "–"}</Link></td><td className="whitespace-nowrap text-ink-2">{ago(s.last_active_at)}</td><td className="text-right"><LinkButton size="sm" href={`/records/${s.id}?tab=guardrails`}><Wrench />Fixes</LinkButton></td></tr>)}</Table></Panel>}
          {tab === "where" && <Panel title={`${plural(c.addresses.length, "address", "addresses")}, ${fresh ? `${fresh} never seen before` : "all known"}`} body="p-0"><Table label="Addresses" head={["Address", "Country", "Calls", "Refused", { label: "First", cut: 1 }, "Last"]}>{c.addresses.map((a) => <tr key={a.ip}><td><span className="flex items-center gap-2"><Link href={`/activity?ip=${encodeURIComponent(a.ip)}&window=30d`} className="num font-medium hover:underline">{a.ip}</Link>{a.is_new && <Badge tone="bad">New</Badge>}</span></td><td>{country(a.country) || "–"}</td><td className="num">{int(a.events)}</td><td className="num">{a.denied || "–"}</td><td className="whitespace-nowrap text-ink-2">{dateTime(a.first_at)}</td><td className="whitespace-nowrap text-ink-2">{dateTime(a.last_at)}</td></tr>)}</Table></Panel>}
          {tab === "reach" && <Panel title="What they could reach" about="Everything their rights allow, used or not. This is what to check if somebody got in." body={c.reach.length ? "p-0" : undefined}>{!c.reach.length ? <Empty title="Nothing known" className="py-6" /> : <Table label="What they could reach" head={["Resource", { label: "Type", cut: 1 }, "Sensitivity", "May"]}>{c.reach.map((r) => <tr key={r.id + r.relation}><td><Thing id={r.id} name={r.name} platform={r.platform} type={r.type} /></td><td><TypeTag type={r.type} platform={r.platform} /></td><td>{r.sensitivity ? <Tag hue={SENSE[r.sensitivity]?.[1]}>{SENSE[r.sensitivity]?.[0] ?? human(r.sensitivity)}</Tag> : <span className="text-ink-3">–</span>}</td><td>{r.writes ? "Read and change" : "Read"}</td></tr>)}</Table>}</Panel>}
          {tab === "notes" && <Notes c={c} can={can && open} />}
        </div>
        <div className="grid grid-cols-1 gap-5">
          <Panel title="Summary">{c.summary ? <p className="whitespace-pre-line">{c.summary}</p> : <p className="text-ink-2">Nothing written yet.</p>}
            <Rows className="mt-6 grid-cols-[7rem_minmax(0,1fr)] gap-x-3 gap-y-4" items={[["Lead", <Who key="l" value={c.lead} />, UserIcon], ["Severity", <Severity key="s" value={c.severity} />, WarningIcon], ["Period", `${dayMonth(c.window_from)} to ${dayMonth(c.window_to)}`, CalendarBlankIcon], ["Opened", `${date(c.created_at)}, by ${person(c.created_by)}`, ClockIcon], ...(c.verdict ? [["Result", VERDICT[c.verdict], ScalesIcon] as [string, string, typeof ScalesIcon]] : [])]} />
          </Panel>
          <Panel title="Stop the damage" about="On the platform itself, in this order"><ol className="list-decimal space-y-2.5 pl-5 marker:text-ink-3"><li>Switch off or replace the credentials of the {c.subjects.length === 1 ? "identity" : "identities"}.</li><li>Take away rights it does not need today.</li><li>Look at what it changed, in the timeline.</li><li>Mark this as contained here.</li></ol><p className="mt-4 text-sm text-ink-2">{c.subjects.map((s) => n.short(s.platform)).filter((v, i, a) => a.indexOf(v) === i).join(", ")} {c.subjects.length === 1 ? "is" : "are"} only read by this product, so these steps are done by a person.</p></Panel>
        </div>
      </div>
      {close && <CloseDialog busy={patch.isPending} onClose={() => setClose(false)} save={(verdict, summary) => patch.mutate({ status: "closed", verdict, summary })} text={c.summary ?? ""} />}
      {edit && <EditDialog c={c} busy={patch.isPending} onClose={() => setEdit(false)} save={(v) => patch.mutate(v)} />}
      {more && <AddWho id={c.id} onClose={() => setMore(false)} />}
      {pin && <NoteDialog id={c.id} event={pin} onClose={() => setPin(null)} />}
    </Page>
  );
}
type Step = CaseFull["timeline"][number];
const STANDS = ["alert", "anomaly", "refused", "denied", "finding", "change"];
/** What happened, by day. What stands out can be looked at alone, and anything can be kept as proof. */
function Timeline({ c, keep }: { c: CaseFull; keep?: (e: Step) => void }) {
  const [only, setOnly] = useParam("only"), rows = only ? c.timeline.filter((e) => STANDS.includes(e.kind)) : c.timeline, days = [...new Set(rows.map((e) => date(e.at)))], name = c.subjects.length === 1 ? c.subjects[0].name : "";
  const say = (t: string) => (name && t.startsWith(`${name} `) ? t.slice(name.length + 1).replace(/^./, (x) => x.toUpperCase()) : t), where = (t: string) => t.replace(/(^|, |country: )([A-Z]{2})(?=$|[,;])/g, (_, a, b) => a + country(b));
  if (!c.timeline.length) return <Panel><Empty title="Nothing in this period" className="py-6">Widen the period with Edit.</Empty></Panel>;
  return (
    <Panel title={plural(rows.length, "entry", "entries")} about="The latest first, in your time" actions={<Segmented label="What to show" value={only || "all"} onChange={(v) => setOnly(v === "all" ? "" : v)} items={[{ key: "all", label: "Everything" }, { key: "odd", label: "Stands out" }]} />} body="px-0 pb-2">
      {days.map((d) => (
        <section key={d}><h3 className="border-y bg-soft px-5 py-2 text-sm font-medium text-ink-2">{d}</h3>
          <ol className="divide-y">{rows.filter((e) => date(e.at) === d).map((e) => { const [word, hue, Sign] = KIND[e.kind] ?? [human(e.kind), 232, PulseIcon]; return (
            <li key={e.kind + e.id} className="group flex items-start gap-3.5 px-5 py-3.5"><time dateTime={e.at} className="num w-11 shrink-0 pt-2 text-sm text-ink-3">{time(e.at)}</time><Tile icon={Sign} hue={hue} />
              <div className="min-w-0 flex-1"><p className="flex flex-wrap items-center gap-x-2.5"><span className="wrap-anywhere font-medium">{say(e.title)}</span>{(e.severity === "critical" || e.severity === "high") && <Severity value={e.severity} />}</p><p className="wrap-anywhere text-sm text-ink-2">{word}{e.detail && `, ${where(e.detail)}`}</p></div>
              {keep && <Button size="sm" look="quiet" aria-label={`Keep as proof: ${e.title}`} onClick={() => keep(e)}><Bookmark /><span className="max-sm:hidden">Keep</span></Button>}
            </li>); })}</ol>
        </section>))}
    </Panel>
  );
}
function CloseDialog({ text, save, busy, onClose }: { text: string; save: (v: string, s: string) => void; busy: boolean; onClose: () => void }) {
  const [v, setV] = useState("harmless"), [s, setS] = useState(text);
  return <Dialog open onClose={onClose} title="Close with a result" footer={<><Button onClick={onClose}>Cancel</Button><Button look="primary" busy={busy} onClick={() => save(v, s)}>Close investigation</Button></>}><div className="space-y-4"><Field label="What was it"><Select value={v} onChange={(e) => setV(e.target.value)}>{Object.entries(VERDICT).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field><Field label="Summary" help="What happened, how you know, and what was done."><Textarea rows={5} maxLength={4000} value={s} onChange={(e) => setS(e.target.value)} /></Field></div></Dialog>;
}
function EditDialog({ c, save, busy, onClose }: { c: CaseFull; save: (v: Record<string, unknown>) => void; busy: boolean; onClose: () => void }) {
  const [sev, setSev] = useState<string>(c.severity), [lead, setLead] = useState(c.lead ?? ""), [text, setText] = useState(c.summary ?? "");
  return <Dialog open onClose={onClose} title="Edit" footer={<><Button onClick={onClose}>Cancel</Button><Button look="primary" busy={busy} onClick={() => save({ severity: sev, lead, summary: text })}>Save</Button></>}><div className="space-y-4"><div className="grid gap-4 sm:grid-cols-2"><Field label="Lead"><PersonSelect value={lead} onChange={setLead} none="Nobody" /></Field><Field label="Severity"><Select value={sev} onChange={(e) => setSev(e.target.value)}>{["critical", "high", "medium", "low"].map((s) => <option key={s} value={s}>{human(s)}</option>)}</Select></Field></div><Field label="Summary"><Textarea rows={5} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} /></Field></div></Dialog>;
}
function AddWho({ id, onClose }: { id: string; onClose: () => void }) {
  const [who, setWho] = useState<{ id: string; name: string; platform: string }[]>([]), save = useAct(() => api.post(`/investigations/${id}/subjects`, { principal_ids: who.map((w) => w.id) }), { done: "Added", then: onClose });
  return <Dialog open onClose={onClose} title="Add identities" footer={<><Button onClick={onClose}>Cancel</Button><Button look="primary" disabled={!who.length} busy={save.isPending} onClick={() => save.mutate()}>Add</Button></>}><Field label="Identities"><IdentityPicker value={who} onChange={setWho} /></Field></Dialog>;
}
function NoteDialog({ id, event, onClose }: { id: string; event: { id: string; title: string }; onClose: () => void }) {
  const [text, setText] = useState(event.title), save = useAct(() => api.post(`/investigations/${id}/notes`, { kind: "evidence", body: text, event_id: event.id }), { done: "Kept as proof", then: onClose });
  return <Dialog open onClose={onClose} title="Keep as proof" about="It stays here even when the log is deleted later." footer={<><Button onClick={onClose}>Cancel</Button><Button look="primary" busy={save.isPending} disabled={!text.trim()} onClick={() => save.mutate()}>Keep</Button></>}><Field label="What it shows"><Textarea rows={4} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} /></Field></Dialog>;
}
function Notes({ c, can }: { c: CaseFull; can: boolean }) {
  const person = usePerson(), [text, setText] = useState(""), add = useAct(() => api.post(`/investigations/${c.id}/notes`, { kind: "note", body: text }), { done: "Note added", then: () => setText("") });
  return <Panel>{can && <form className="mb-6 flex items-start gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) add.mutate(); }}><Textarea aria-label="New note" rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="What did you find?" /><Button type="submit" look="primary" busy={add.isPending} disabled={!text.trim()}><StickyNote />Add</Button></form>}
    {!c.notes.length ? <Empty title="No notes yet" className="py-6" icon={AlertTriangle}>Write down what you rule out too. It saves the next person the work.</Empty> : <ul className="space-y-5">{c.notes.map((x) => <li key={x.id} className="flex gap-3"><Avatar name={person(x.author)} className="size-8" /><div className="min-w-0"><p className="flex flex-wrap items-center gap-2 text-sm text-ink-2">{person(x.author)}, {ago(x.at)}{x.kind === "evidence" && <Badge tone="brand"><Bookmark aria-hidden />Proof</Badge>}</p><p className="mt-0.5 whitespace-pre-line wrap-anywhere">{x.body}</p></div></li>)}</ul>}</Panel>;
}
