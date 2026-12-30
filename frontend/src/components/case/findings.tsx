"use client";
import { ArrowUUpLeftIcon, CheckCircleIcon, DownloadSimpleIcon, ListMagnifyingGlassIcon, ShieldCheckIcon, WrenchIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { int, plural } from "@/lib/format";
import { useAct, useDebounced, useFits } from "@/lib/hooks";
import { Command } from "../command";
import { Severity } from "../labels";
import { Badge, Button, Checkbox, Dialog, Empty, Field, Input, Loading, Panel, Problem, Rows, Segmented, Table, Textarea, type Row } from "../ui";
import { Pages, usePages } from "./events";
import { LEVELS, short, useCase, useCaseGet, utc, utcFull, utcRow, Value, type Analysis, type Ev, type Finding, type FindingFull } from "./kit";

const GROUP: Record<string, string> = { high: "Critical and high", medium: "Medium and up", low: "Without notes" };
export const level = (s: string) => (s === "info" ? "Note" : s[0].toUpperCase() + s.slice(1));
/** One detection each, the worst first. On a wide screen the chosen one stands beside the list. */
export function Findings({ a, open }: { a: Analysis; open: string }) {
  const { filters: f, patch, finding } = useCase(), wide = useFits("(min-width: 1360px)"), cleared = f.status === "cleared", [text, setText] = useState(f.q ?? ""), typed = useDebounced(text.trim(), 250), sent = useRef(f.q ?? "");
  useEffect(() => { if (typed !== sent.current) { sent.current = typed; patch({ q: typed || undefined }); } }, [typed, patch]);
  const grade = cleared ? {} : f.severity ? { severity: f.severity } : f.min ? { min: f.min } : {}, at = usePages(JSON.stringify([f.severity, f.min, f.q, f.status]), 25);
  const q = useCaseGet<{ findings: Finding[]; total: number }>("/findings", { ...grade, q: f.q, status: cleared ? "cleared" : "open", limit: at.size, offset: at.offset }), rows = q.data?.findings, count = (k: string) => a.counts[k] ?? 0, upTo = (k: string) => LEVELS.slice(0, LEVELS.indexOf(k as "low") + 1).reduce((n, l) => n + count(l), 0);
  const pick = cleared ? "cleared" : f.severity ?? (f.min ? `min:${f.min}` : "all"), docked = wide && Boolean(rows?.length), now = open || rows?.[0]?.id || "";
  const choose = (v: string) => patch({ status: v === "cleared" ? v : undefined, severity: LEVELS.includes(v as "low") ? v : undefined, min: v.startsWith("min:") ? v.slice(4) : undefined });
  const bar = (
    <div className={cn("flex flex-wrap items-center gap-3", docked ? "mb-4" : "border-b px-5 py-4")}>
      <Segmented label="Severity" value={pick} onChange={choose} items={[{ key: "all", label: <Count2 l="All" n={upTo("info")} /> }, ...(f.min && !cleared ? [{ key: `min:${f.min}`, label: <Count2 l={GROUP[f.min] ?? level(f.min)} n={upTo(f.min)} /> }] : []), ...LEVELS.filter((l) => count(l) > 0 || f.severity === l).map((l) => ({ key: l, label: <Count2 l={l === "info" ? "Notes" : level(l)} n={count(l)} /> })), ...(a.cleared > 0 || cleared ? [{ key: "cleared", label: <Count2 l="Expected" n={a.cleared} /> }] : [])]} />
      <div className="ml-auto w-full sm:w-64"><Input type="search" data-search aria-label="Search findings" placeholder="Search findings" value={text} onChange={(e) => setText(e.target.value)} /></div>
    </div>
  );
  return (
    <>{docked && bar}
    <div className={cn(docked && "grid items-start gap-5 [grid-template-columns:minmax(0,1fr)_minmax(0,1.15fr)]")}>
      <Panel body="p-0" className="overflow-hidden">
        {!docked && bar}
        {q.error && !rows ? <Problem error={q.error} retry={() => q.refetch()} /> : !rows ? <Loading rows={8} /> : !rows.length ? <Empty icon={cleared ? ShieldCheckIcon : CheckCircleIcon} title={f.q ? "Nothing matches" : cleared ? "Nothing marked as expected" : "No findings here"}>{f.q ? "Try another word or severity." : cleared ? "What somebody explained is kept here, with the reason." : "There is no open finding of this severity."}</Empty> : (
          <div className={cn(q.isPlaceholderData && "opacity-60 transition-opacity")}>
            {docked ? <List rows={rows} now={now} onPick={finding} /> : (
              <Table label="Findings" className="rounded-none" head={["Finding", "Severity", { label: "Identity", cut: 4 }, { label: "Target", cut: 1 }, { label: "Events", className: "text-right" }, { label: "First seen (UTC)", cut: 3 }, { label: "Tactic", cut: 2 }]}>
                {rows.map((x) => <tr key={x.id} onClick={() => finding(x.id)} className="cursor-pointer">
                  <td className="max-w-lg"><button type="button" onClick={() => finding(x.id)} className="text-left font-medium underline-offset-2 hover:underline">{x.title}</button><p className="line-clamp-2 text-sm text-ink-2">{x.summary}</p></td>
                  <td><Severity value={x.severity} /></td><td className="max-w-48"><Value k="actor" v={x.actor}>{short(x.actor)}</Value></td><td className="max-w-40 truncate text-ink-2" title={x.target ?? ""}>{x.target ?? "–"}</td><td className="num text-right">{int(x.count)}</td><td className="num whitespace-nowrap text-ink-2">{utc(x.first)}</td><td className="text-ink-2">{x.tactic || "–"}</td>
                </tr>)}
              </Table>
            )}
            <Pages at={at} total={q.data!.total} />
          </div>
        )}
      </Panel>
      {docked && <Beside id={now} />}
    </div></>
  );
}
const Count2 = ({ l, n }: { l: string; n: number }) => <span className="inline-flex items-center gap-1.5">{l}<span className="num font-normal text-inherit">{int(n)}</span></span>;
/** The list half. The arrow keys go from one finding to the next. */
function List({ rows, now, onPick }: { rows: Finding[]; now: string; onPick: (id: string) => void }) {
  const box = useRef<HTMLUListElement>(null), stop = rows.some((r) => r.id === now) ? now : rows[0].id;
  const key = (e: React.KeyboardEvent) => {
    const i = rows.findIndex((r) => r.id === stop), to = { ArrowDown: Math.min(rows.length - 1, i + 1), ArrowUp: Math.max(0, i - 1), Home: 0, End: rows.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault(); onPick(rows[to].id); box.current?.querySelectorAll<HTMLElement>("[data-row]")[to]?.focus();
  };
  return (
    <ul ref={box} aria-label="Findings, the worst first" onKeyDown={key} className="divide-y">
      {rows.map((x) => { const on = x.id === now; return (
        <li key={x.id}><button type="button" data-row tabIndex={x.id === stop ? 0 : -1} aria-current={on || undefined} onClick={() => onPick(x.id)} className={cn("relative flex w-full gap-3.5 px-5 py-3.5 text-left -outline-offset-2 transition-colors", on ? "bg-brand-soft" : "hover:bg-soft")}>
          {on && <span aria-hidden className="absolute inset-y-0 left-0 w-0.5 bg-brand" />}
          <Severity value={x.severity} bare className="mt-1.5 self-start" />
          <span className="min-w-0 flex-1"><span className="flex items-baseline justify-between gap-3"><span className="font-medium">{x.title}</span><span className="num shrink-0 text-sm text-ink-3">{utc(x.first)}</span></span><span className="mt-0.5 block truncate text-sm text-ink-2" title={x.actor}>{[short(x.actor), plural(x.count, "event"), x.attempted && "refused"].filter(Boolean).join(" · ")}</span></span>
        </button></li>); })}
    </ul>
  );
}
function Beside({ id }: { id: string }) {
  const q = useCaseGet<FindingFull>(`/findings/${encodeURIComponent(id)}`), f = q.data;
  return <section aria-label="The chosen finding" className="panel sticky top-4 flex max-h-[calc(100dvh-2rem)] min-w-0 flex-col overflow-hidden rounded-lg border bg-surface"><header className="border-b px-6 py-5"><h2 className="text-lg">{f?.title ?? "\u00a0"}</h2></header><div key={id} data-scroll tabIndex={0} className="fade-in min-h-0 flex-1 overflow-y-auto px-6 py-5 -outline-offset-2"><Detail q={q} /></div></section>;
}
export function FindingDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useCaseGet<FindingFull>(`/findings/${encodeURIComponent(id)}`);
  return <Dialog open side onClose={onClose} title={q.data?.title ?? "Finding"}><Detail q={q} /></Dialog>;
}

function Detail({ q }: { q: ReturnType<typeof useCaseGet<FindingFull>> }) {
  const { go, event, id, name } = useCase(), f = q.data, [busy, setBusy] = useState(false);
  if (q.error) return <Problem error={q.error} retry={() => q.refetch()} className="mx-0" />;
  if (!f) return <Loading rows={8} className="p-0" />;
  const csv = async () => { setBusy(true); try { await evidence(id, f, name); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); } };
  const flow = (k: string, l: string[]) => <span className="flex flex-wrap gap-x-3 gap-y-1">{l.slice(0, 12).map((v) => <Value key={v} k={k} v={v} mono />)}{l.length > 12 && <span className="text-ink-3">and {int(l.length - 12)} more</span>}</span>;
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2"><Severity value={f.severity} />{f.confidence && <Badge title="How sure the analysis is">{f.confidence}</Badge>}{f.attempted && <Badge tone="good">Was refused</Badge>}{f.cleared && <Badge tone="good">Expected</Badge>}</div>
      <p className="max-w-[75ch]">{f.summary}</p>
      <Rows className="mt-6" items={([["Identity", <Value key="a" k="actor" v={f.actor} className="wrap-anywhere" />], f.origin && f.origin !== f.actor && ["Started by", <Value key="o" k="actor" v={f.origin} className="wrap-anywhere" />], f.target && ["Target", f.target], ["Time (UTC)", <span key="t" className="num">{utcFull(f.first)}{f.last !== f.first && ` to ${utcFull(f.last)}`}</span>], ["Tactic", <span key="m">{f.tactic}{f.technique && <> · <a href={`https://attack.mitre.org/techniques/${f.technique.replace(".", "/")}/`} target="_blank" rel="noreferrer" className="underline underline-offset-2">{f.technique}</a></>}</span>], f.ips.length > 0 && ["Address", flow("ip", f.ips)], f.keys.length > 0 && ["Access key", flow("key", f.keys)]] as (Row | false | "")[]).filter((x): x is Row => Boolean(x))} />
      {f.description && <section className="mt-7"><h3 className="text-md">What it means</h3><p className="mt-1 max-w-[75ch] text-ink-2">{f.description}</p></section>}
      {f.remediation && <section className="mt-7 rounded-lg border bg-soft p-4"><h3 className="flex items-center gap-2 text-md"><WrenchIcon aria-hidden className="size-[18px] text-ink-3" />What to do</h3><p className="mt-1 max-w-[75ch] whitespace-pre-line">{f.remediation}</p>{f.cli && <div className="mt-3"><Command>{f.cli}</Command></div>}</section>}
      {f.credential_chain && f.credential_chain.length > 0 && <section className="mt-7"><h3 className="mb-2 text-md">Where the credentials came from</h3><ol className="divide-y rounded-lg border">{f.credential_chain.map((c, i) => <li key={i} className="px-4 py-3"><p className="font-medium">{c.method}</p><p className="flex flex-wrap gap-x-3 text-sm text-ink-2"><span className="wrap-anywhere">{short(c.identity)}</span>{c.key && <span className="font-mono">{c.key}</span>}{c.ip && <span className="font-mono">{c.ip}</span>}<span className="num">{utc(c.time)}</span></p></li>)}</ol></section>}
      <section className="mt-7">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h3 className="text-md">Evidence <span className="num font-normal text-ink-3">{int(f.evidence_total)}</span></h3>{f.evidence_total > 0 && <span className="flex gap-2"><Button size="sm" look="quiet" busy={busy} onClick={csv}><DownloadSimpleIcon />CSV</Button><Button size="sm" onClick={() => go("events", { finding: f.id })}><ListMagnifyingGlassIcon />Open in events</Button></span>}</div>
        {f.evidence_events.length ? <div className="max-h-80 overflow-y-auto rounded-lg border"><Table label="Evidence" head={["Event", "When", { label: "Address", cut: 1 }, { label: "Error", cut: 2 }]}>{f.evidence_events.map((e) => <tr key={e.event_id} onClick={() => event(e.event_id)} className="cursor-pointer"><td><button type="button" onClick={(x) => { x.stopPropagation(); event(e.event_id); }} className="text-left font-medium underline-offset-2 hover:underline">{e.event_name}</button></td><td className="num whitespace-nowrap text-ink-2">{utcRow(e.event_time)}</td><td className="font-mono text-[0.92em] text-ink-2">{e.source_ip ?? "–"}</td><td className={e.error_code ? "text-bad-ink" : "text-ink-3"}>{e.error_code ?? "–"}</td></tr>)}</Table></div> : <p className="text-ink-2">No single events are kept for this finding.</p>}
        {f.evidence_total > f.evidence_events.length && f.evidence_events.length > 0 && <p className="mt-2 text-sm text-ink-3">The first {int(f.evidence_events.length)} are shown.</p>}
      </section>
      <Decide key={f.id} f={f} />
      <details className="mt-7"><summary className="cursor-pointer font-medium">Technical details</summary><pre tabIndex={0} aria-label="Technical details" className="mt-2 max-h-80 overflow-auto rounded-lg border bg-soft p-4 font-mono text-xs leading-relaxed text-ink-2">{JSON.stringify(f.details, null, 2)}</pre>{f.source && <p className="mt-2 text-sm text-ink-3">Found by {f.source}, detection {f.rule_id}</p>}</details>
    </>
  );
}

/** Whether somebody can explain it. The explanation is kept with the case and changes the next result. */
function Decide({ f }: { f: FindingFull }) {
  const { id, can, mayReview, again, run } = useCase(), [open, setOpen] = useState(false), [note, setNote] = useState(""), [always, setAlways] = useState(false), at = `/assessment/cases/${id}`;
  const save = useAct(async (status: "benign" | "open") => {
    await api.put(`${at}/findings/${encodeURIComponent(f.id)}/review`, { status, note: note.trim() });
    if (status === "benign" && always) await api.post(`${at}/allowlist`, { rule_id: f.rule_id, actor: f.actor, ip: "", note: note.trim() }).catch((e) => { toast.error(`Marked as expected, but it will be reported again: ${(e as Error).message}`); });
  }, { then: (_, status) => { setOpen(false); setNote(""); setAlways(false); toast.success(status === "benign" ? "Marked as expected" : "Opened again", { description: again ? "It counts from the next analysis with new logs." : "Run the analysis again to count it in the result.", action: can && !again ? { label: "Run again", onClick: () => void run() } : undefined }); } });
  if (f.cleared) return <section className="mt-7 flex flex-wrap items-start gap-x-4 gap-y-3 rounded-lg border p-4"><ShieldCheckIcon aria-hidden weight="fill" className="mt-0.5 size-5 shrink-0 text-good" /><div className="min-w-0 flex-1 basis-56"><p className="font-medium">Expected, says {f.cleared.by}</p><p className="text-ink-2">{f.cleared.note}</p>{f.cleared.at && <p className="num text-sm text-ink-3">{utc(f.cleared.at)} UTC</p>}</div>{mayReview && <Button size="sm" busy={save.isPending} onClick={() => save.mutate("open")}><ArrowUUpLeftIcon />Open again</Button>}</section>;
  if (!mayReview) return null;
  return (
    <section className="mt-7 rounded-lg border p-4">
      {!open ? <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-ink-2">Did the owner confirm that this is fine?</p><Button size="sm" onClick={() => setOpen(true)}><ShieldCheckIcon />Mark as expected</Button></div> : (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate("benign"); }}>
          <Field label="Why is this expected?"><Textarea autoFocus required rows={2} maxLength={2000} value={note} placeholder="Confirmed with the owner: work of a supplier, finished on 4 December." onChange={(e) => setNote(e.target.value)} /></Field>
          {f.rule_id && <Checkbox checked={always} onChange={setAlways} label={<>Do not report it again for <b className="font-medium wrap-anywhere">{short(f.actor)}</b></>} />}
          <div className="flex justify-end gap-2"><Button size="sm" onClick={() => setOpen(false)}>Cancel</Button><Button size="sm" look="primary" type="submit" busy={save.isPending} disabled={!note.trim()}>Mark as expected</Button></div>
        </form>
      )}
    </section>
  );
}

const FIELDS = ["event_time", "event_id", "actor", "session_name", "event_name", "event_source", "source_ip", "aws_region", "account", "access_key", "error_code"] as const;
/** What a spreadsheet would take for a formula is written as text: these values come from whoever made the calls. */
const cell = (v: unknown) => { const s = v === null || v === undefined ? "" : String(v), safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };
async function evidence(id: string, f: FindingFull, name: string) {
  const rows: Ev[] = [];
  while (rows.length < f.evidence_total) { const p = await api.get<{ rows: Ev[] }>(`/assessment/cases/${id}/events`, { finding: f.id, limit: 500, offset: rows.length }); if (!p.rows.length) break; rows.push(...p.rows); }
  const at = URL.createObjectURL(new Blob([[FIELDS.join(","), ...rows.map((r) => FIELDS.map((k) => cell(r[k])).join(","))].join("\n")], { type: "text/csv" })), a = document.createElement("a");
  a.href = at; a.download = `${name.replace(/[^\w-]+/g, "-")}-${f.id}-evidence.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(at), 60_000);
}
