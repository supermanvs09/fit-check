"use client";
import { ArrowLeft, Binoculars, ChevronLeft, ChevronRight, Dna, FlaskConical, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { ago, country, dateTime, dayMonth, human, plural, time } from "@/lib/format";
import { useCan, useGet, useNames, useParam } from "@/lib/hooks";
import type { Anomaly, BehaveFull, Event, Odd, OddCounts, PageOf } from "@/lib/types";
import { bare, Evidence, factor, kindOf, ODD_KINDS, seen, signOf } from "./anomaly";
import { PlatformTile } from "./brand";
import { Lines, WeekHours } from "./charts";
import { Owner, Score, Severity, SEVS, Status } from "./labels";
import { FilterBar, ListTable, useList } from "./lists";
import { Badge, IconButton, LinkButton, Loading, Note, Panel, Segmented, Tip } from "./ui";

/** One thing that did not fit, as somebody would say it. */
const SAY: Record<string, (v: string) => string> = { new_country: (v) => `First time from ${v}`, new_network: (v) => `First time from ${v}`, new_action: (v) => `First time doing ${v}`, new_app: (v) => `First time opening ${v}`, new_resource: (v) => `First time asking for ${v}`, new_device: (v) => `First time on ${v}`, new_method: (v) => `First time signing in with ${v}`, unusual_hour: (v) => `Active on ${v}, when it never is`, errors: (v) => `Fails in a new way: ${v}` };
const say = (a: { kind: string; observed: string; expected: string }) => (a.kind === "volume" ? `${a.observed}${factor(a) > 1 ? `, ${factor(a)} times as much as normal` : ""}` : SAY[a.kind]?.(seen(a)) ?? seen(a));

/** What does not fit: a list of identities, and one of them on the whole page. */
export function Unusual() {
  const [who] = useParam("who"), n = useNames(), list = useList<Odd, OddCounts>("/anomalies/identities", { size: 12, fixed: { status: "new" }, tally: (c) => ({ state: { "": c.new, suspicious: c.suspicious, expected: c.expected, trial: c.trial } }), fields: [
    { key: "state", param: "status", label: "Status", first: "To look at", options: [["suspicious", "Suspicious"], ["expected", "Expected"], ["trial", "On trial"]], send: (v) => (v === "trial" ? { mode: "trial", status: undefined } : { status: v }) },
    { key: "about", label: "Who", options: [["app", "Apps and machines"], ["user", "People"]] }, { many: true, key: "kind", label: "Signal", options: ODD_KINDS }, { many: true, key: "severity", label: "Severity", options: SEVS.map((s) => [s, human(s)]) }] });
  const trial = list.params.get("state") === "trial", go = (id: string) => { list.set({ who: id, page: list.params.get("page") ?? "" }); document.getElementById("main")?.scrollTo({ top: 0 }); };
  if (who) return <One key={`${who}${trial}`} id={who} rows={list.rows} trial={trial} go={go} />;
  return (
    <>
      <FilterBar list={list} placeholder="Identity or action" />
      {trial && <Note icon={FlaskConical} className="mb-4">These identities are on trial: what is normal for them is learned but not proved yet, so nothing here raises an alert or asks for a decision.</Note>}
      <ListTable<Odd> list={list} id={(r) => r.principal_id} label="Identities that behave unlike before" head={["Identity", "What did not fit", { label: "Signals", cut: 1 }, "Severity", { label: "Owner", cut: 2 }, "Last time"]} empty={{ icon: ShieldCheck, title: "Nothing unusual", text: "Every identity behaves as it did before." }}
        row={(r) => { const [top, ...more] = r.items; return (
          <>
            <td><div className="flex items-center gap-3"><PlatformTile name={r.platform} type={r.type} tip /><div className="min-w-0"><button type="button" onClick={() => go(r.principal_id)} className="block max-w-52 truncate text-left font-medium hover:underline" title={r.name}>{r.name}</button><p className="max-w-52 truncate text-sm text-ink-2">{n.type(r.type)}</p></div></div></td>
            <td><p className="max-w-[26rem] truncate" title={say(top)}>{say(top)}</p>{more.length > 0 && <p className="max-w-[26rem] truncate text-sm text-ink-2">{more.map(seen).join(", ")}{r.count > r.items.length && ` and ${r.count - r.items.length} more`}</p>}</td>
            <td><span className="flex -space-x-1.5">{r.kinds.map((k) => { const Sign = signOf(k); return <Tip key={k} text={kindOf(k)}><span role="img" aria-label={kindOf(k)} className="grid size-7 place-items-center rounded-full border bg-surface text-ink-2"><Sign className="size-4" /></span></Tip>; })}</span></td>
            <td><Severity value={r.severity} /></td><td><Owner team={r.owner_team} /></td><td className="whitespace-nowrap text-ink-2">{ago(r.last_at)}</td>
          </>); }} />
    </>
  );
}

const HOURS = 36e5, stamp = (t: string) => new Date(t).getTime();
/** Things that happened within six hours of each other are one moment. */
function moments(items: Anomaly[]) {
  const out: { from: number; to: number; items: Anomaly[] }[] = [];
  for (const a of [...items].sort((x, y) => stamp(x.first_at) - stamp(y.first_at))) {
    const from = a.kind === "volume" ? stamp(a.last_at) : stamp(a.first_at), to = stamp(a.last_at), last = out.at(-1);
    if (last && from - last.to < 6 * HOURS && from >= last.from - 6 * HOURS) { last.items.push(a); last.to = Math.max(last.to, to); last.from = Math.min(last.from, from); } else out.push({ from, to, items: [a] });
  }
  return out.reverse();
}
const iso = (n: number) => new Date(n).toISOString(), join = (l: string[]) => (l.length > 1 ? `${l.slice(0, -1).join(", ")} and ${l.at(-1)}` : l[0] ?? "");
/** The moment in one sentence. */
function told(m: { from: number; to: number; items: Anomaly[] }, person: boolean) {
  const of = (k: string) => m.items.filter((a) => a.kind === k), it = person ? "they" : "it", one = (k: string, f: (v: string) => string, many: (n: number) => string) => { const l = of(k); return l.length > 1 ? [many(l.length)] : l.map((a) => f(seen(a))); };
  const first = [...one("new_country", (v) => `came from ${v}`, (k) => `came from ${k} countries`), ...(of("new_country").length ? [] : one("new_network", (v) => `came from the network ${v}`, (k) => `came from ${k} networks`)), ...one("new_device", (v) => `used ${v}`, (k) => `used ${k} devices`), ...one("new_method", (v) => `signed in with ${v}`, (k) => `signed in in ${k} ways`), ...one("new_app", (v) => `opened ${v}`, (k) => `opened ${k} apps`), ...one("new_resource", (v) => `asked for ${v}`, (k) => `asked for ${k} resources`), ...one("new_action", (v) => `did ${v}`, (k) => `did ${k} things`), ...one("errors", (v) => `failed with ${v}`, (k) => `failed in ${k} ways`)];
  const much = of("volume")[0], hour = of("unusual_hour").length > 0, from = iso(m.from), to = iso(m.to), day = dayMonth(from), short = time(from) === time(to), when = day !== dayMonth(to) ? `From ${day} to ${dayMonth(to)}` : short ? `On ${day} at ${time(from)}` : `On ${day}, from ${time(from)} to ${time(to)}`;
  const parts = [...(first.length ? [`${join(first)} for the first time`] : []), ...(much ? [`made ${much.observed.replace(/ in a day$/, " that day")}${factor(much) > 1 ? `, ${factor(much)} times as many as normal` : ""}`] : [])];
  return `${when}, ${it} ${parts.length ? join(parts) : "was active"}${hour ? `, at an hour at which ${it} never ${person ? "are" : "is"}${parts.length ? " active" : ""}` : ""}.`;
}
/** The calls of that moment in their order. What did not fit stands out. */
function Then({ id, m, watched }: { id: string; m: { from: number; to: number; items: Anomaly[] }; watched: boolean }) {
  const from = iso(m.from - 6e4), to = iso(m.to + 6e4), q = useGet<PageOf<Event>>("/activity", { principal_id: id, from, to, page_size: 25 }), rows = [...(q.data?.data ?? [])].reverse(), total = q.data?.pagination.total_count ?? 0, all = new Set(m.items.map((a) => a.observed)), nets = m.items.filter((a) => a.kind === "new_network").map((a) => a.observed.replace(/\.0\/24$/, "."));
  const Mark = ({ on, children }: { on: boolean; children: React.ReactNode }) => <span className={cn(on && "font-medium text-bad-ink")}>{children}</span>;
  if (q.isLoading) return <Loading rows={4} className="px-5 pb-5" />;
  if (!rows.length) return <p className="px-5 pb-5 text-ink-2">The single {watched ? "sign-ins" : "calls"} of that time are not kept any more.</p>;
  return (
    <>
      <ol className="border-t">{rows.slice(0, 12).map((e) => { const what = e.action === "sign_in" ? "Sign-in" : e.action; return (
        <li key={e.id} className="grid grid-cols-[3.25rem_minmax(0,1fr)] items-baseline gap-x-4 border-b px-5 py-2.5 last:border-b-0 md:grid-cols-[3.25rem_minmax(0,1.6fr)_minmax(0,1fr)_5rem]">
          <time dateTime={e.at} title={dateTime(e.at)} className="num text-ink-2">{time(e.at)}</time>
          <p className="min-w-0 truncate" title={`${e.action}${e.resource ? ` ${e.resource}` : ""}`}><Mark on={all.has(e.action)}>{what}</Mark>{e.resource && <span className="ml-2 text-ink-2"><Mark on={all.has(e.resource)}>{e.resource}</Mark></span>}</p>
          <p className="min-w-0 truncate text-sm text-ink-2 max-md:col-start-2">{e.country && <Mark on={all.has(e.country)}>{country(e.country)}</Mark>}{e.ip && <span className="num ml-2"><Mark on={nets.some((x) => e.ip!.startsWith(x))}>{e.ip}</Mark></span>}</p>
          <p className={cn("text-sm max-md:col-start-2 md:text-right", e.result === "success" || e.result === "unknown" ? "text-ink-2" : "text-bad-ink")}>{e.result === "denied" ? "Refused" : e.result === "error" ? "Failed" : e.result === "success" ? "Worked" : ""}</p>
        </li>); })}</ol>
      {total > 12 && <p className="border-t px-5 py-3"><Link href={`/activity?identity=${id}&window=30d`} className="font-medium text-brand-ink hover:underline">See all {watched ? "sign-ins" : "calls"}</Link><span className="ml-2 text-sm text-ink-2">{total} in this moment</span></p>}
    </>
  );
}
const WEEKDAY = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
/** Hours of the week, counted from Monday 00:00, at which an unusual hour was seen. */
const oddHours = (items: Anomaly[]) => items.flatMap((a) => { const m = a.kind === "unusual_hour" && /(\w+day) (\d\d):00/.exec(a.observed); return m ? [WEEKDAY.indexOf(m[1]) * 24 + Number(m[2])] : []; });
const hourOf = (t: string) => { const d = new Date(t); return ((d.getUTCDay() + 6) % 7) * 24 + d.getUTCHours(); };

/** One identity: what happened in a sentence, the evidence, and when it was. */
function One({ id, rows, trial, go }: { id: string; rows: Odd[]; trial: boolean; go: (id: string) => void }) {
  const n = useNames(), can = useCan()("write"), q = useGet<PageOf<Anomaly>>("/anomalies", { principal_id: id, page_size: 100, mode: trial ? "trial" : undefined }, { keep: false }), b = useGet<BehaveFull>(`/behaviour/${id}`, undefined, { keep: false }).data, [pick, setPick] = useState("0");
  const items = q.data?.data ?? [], open = items.filter((a) => a.status === "new"), at = rows.findIndex((r) => r.principal_id === id), row = rows[at], a = items[0], name = row?.name ?? a?.principal_name ?? b?.name ?? "", type = row?.type ?? a?.type, platform = row?.platform ?? a?.platform, person = (row?.about ?? a?.about) === "user", watched = a?.source === "monitor";
  const when = moments(open.length ? open : items), m = when[Number(pick)] ?? when[0], signals = new Set((m?.items ?? []).map((x) => x.kind)).size, what = watched ? "sign-ins" : "calls", next = rows[at + 1] ?? rows.find((r) => r.principal_id !== id);
  return (
    <>
      <div className="mb-4 flex items-center justify-between gap-3"><button type="button" onClick={() => go("")} className="item inline-flex items-center gap-1.5 rounded-md py-1 text-ink-2 hover:text-ink"><ArrowLeft className="size-4" />All unusual behaviour</button>
        {at >= 0 && rows.length > 1 && <span className="flex items-center gap-1"><IconButton label="The one before" disabled={at < 1} onClick={() => go(rows[at - 1].principal_id)}><ChevronLeft /></IconButton><span className="num px-1 text-sm text-ink-2">{at + 1} of {rows.length}</span><IconButton label="The next one" disabled={at >= rows.length - 1} onClick={() => go(rows[at + 1].principal_id)}><ChevronRight /></IconButton></span>}</div>
      {q.isLoading ? <Panel><Loading rows={6} className="p-0" /></Panel> : !m ? <Note tone="good" icon={ShieldCheck}>Nothing about this identity is unusual any more.</Note> : (
        <div className="space-y-4">
          <section aria-label={name} className="panel overflow-hidden rounded-lg border bg-surface">
            <div className="flex flex-wrap items-start gap-x-4 gap-y-3 px-5 pt-5">
              {platform && <PlatformTile name={platform} type={type} className="size-11" />}
              <div className="min-w-0 flex-1 basis-44"><h2 className="truncate text-lg font-semibold" title={name}><Link href={`/genome/${id}`} className="hover:underline">{name}</Link></h2><p className="flex flex-wrap items-center gap-x-2.5 text-ink-2">{type && n.type(type)}{row?.is_privileged && <Badge tone="bad">Administrator</Badge>}</p></div>
              <span className="flex flex-wrap gap-2"><LinkButton href={`/genome/${id}`}><Dna />Genome</LinkButton>{can && <LinkButton look="primary" href={`/investigations?new=${id}`}><Binoculars />Investigate</LinkButton>}</span>
            </div>
            <p className="max-w-[85ch] text-pretty px-5 py-5 text-md">{told(m, person)}</p>
            <dl className="grid grid-cols-2 gap-px border-t bg-line *:bg-surface max-sm:[&>:last-child]:col-span-2 sm:grid-cols-5">{([["Severity", <Severity key="v" value={SEVS.find((s) => m.items.some((x) => x.severity === s)) ?? "low"} />], ["Signals at once", signals > 1 ? `${signals} kinds` : kindOf(m.items[0].kind)], [open.length && !trial ? "To decide" : "Decided", open.length && !trial ? plural(open.length, "signal") : trial ? "On trial" : <Status key="d" value={items[0].status} />], ["Owner", <Owner key="o" team={row?.owner_team} />], ["Posture score", row?.score === null || row?.score === undefined ? "–" : <Score key="s" value={row.score} />]] as [string, React.ReactNode][]).map(([k, v]) => <div key={k} className="min-w-0 px-5 py-3"><dt className="text-sm text-ink-2">{k}</dt><dd className="mt-0.5 truncate">{v}</dd></div>)}</dl>
          </section>
          {!open.length && !trial && next && <Note tone="good" icon={ShieldCheck} action={<button type="button" onClick={() => go(next.principal_id)} className="btn btn-up h-8 rounded-md border bg-surface px-3 text-sm font-medium shadow-btn">Next: {next.name}</button>}>Everything about this identity is decided.</Note>}
          <Panel title="What did not fit" about={`Beside each, what was normal${b?.days_seen ? ` over ${plural(b.days_seen, "day")}` : ""}`} body="p-0"><Evidence className="border-t" items={items} trial={trial} /></Panel>
          <Panel title="What happened then" about={`Every ${watched ? "sign-in" : "call"} of that moment in its order. What did not fit is red.`} body="p-0" actions={when.length > 1 && <Segmented label="Moment" value={String(Math.min(Number(pick), when.length - 1))} onChange={setPick} items={when.slice(0, 4).map((x, i) => ({ key: String(i), label: `${dayMonth(iso(x.from))}, ${time(iso(x.from))}` }))} />}><Then id={id} m={m} watched={watched} /></Panel>
          {b && <div className="grid grid-cols-[minmax(0,1fr)] gap-4 xl:grid-cols-2">
            <Panel title={`${watched ? "Sign-ins" : "Calls"} a day`} about="The band is its normal range. A dot is a day with something that did not fit."><Lines area label={`${what} per day by ${name}`} height={196} data={b.daily} series={[{ key: "count", label: watched ? "Sign-ins" : "Calls", color: "var(--series-1)" }]} when={dayMonth} band={[Math.max(0, b.daily_mean - b.daily_stddev), b.daily_mean + b.daily_stddev, "Normal"]} marks={items.map((x) => ({ date: x.last_at.slice(0, 10), text: bare({ ...x, principal_name: name }) }))} /></Panel>
            <Panel title="Hours of the week" about="In UTC, darker means more. Where it did not fit is marked."><WeekHours hours={b.hours} odd={oddHours(items)} seen={[...new Set(items.map((x) => hourOf(x.last_at)))]} label={`When ${name} is active`} /></Panel>
          </div>}
        </div>
      )}
    </>
  );
}
