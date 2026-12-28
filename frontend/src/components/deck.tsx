"use client";
import { Check, ChevronLeft, ChevronRight, CircleCheck, Clock3, OctagonAlert, Undo2, Wrench, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { ago, int, plural } from "@/lib/format";
import { useAct, useCan, useGet, useNames } from "@/lib/hooks";
import type { Anomaly, FindingFull, Home, Leak, PageOf, PlanFull, Todo } from "@/lib/types";
import { land, useDecide } from "./anomaly";
import { PlatformTile } from "./brand";
import { PlanDialog, Steps } from "./finding";
import { Owner, Score, Severity, usePerson } from "./labels";
import { Decide } from "./leak";
import { Badge, Button, Dialog, Empty, Field, IconButton, LinkButton, Loading, Problem, Textarea } from "./ui";

const WHAT: Record<Todo["kind"], string> = { plan_review: "Fix to approve", plan_apply: "Fix to carry out", alert: "Alert", anomaly: "Unusual behaviour", leak: "Secret in source code" };
const ALERT: Record<string, string> = { critical_finding: "Critical finding", exposed_secret: "Secret in source code", anomaly: "Unusual behaviour", score_drop: "Score fell", expiring: "Expires soon", sync_failed: "Cannot be read" };
const what = (t: Todo) => (t.kind === "alert" ? ALERT[t.what] ?? "Alert" : WHAT[t.kind]);
const key = (t: Todo) => `${t.kind}:${t.id}`;
type Card = { t: Todo; onDone: () => void; extra: React.ReactNode };

/** Who or what it is about: face, name, one line, and how bad it is. */
const Head = ({ t, title, line, end }: { t: Todo; title: string; line: React.ReactNode; end?: React.ReactNode }) => (
  <div className="flex items-start gap-3.5">
    <PlatformTile name={t.platform} type={t.type} className="size-11" />
    <div className="min-w-0 flex-1"><h2 className="break-words text-lg leading-6">{title}</h2><p className="mt-0.5 text-ink-2">{line}</p></div>
    <span className="flex shrink-0 items-center gap-3 max-sm:hidden">{end}</span>
  </div>
);
const Fact = ({ label, children }: { label: string; children: React.ReactNode }) => <div className="min-w-0 bg-surface px-4 py-3"><dt className="text-sm text-ink-3">{label}</dt><dd className="mt-1 min-w-0">{children}</dd></div>;
const Facts = ({ children }: { children: React.ReactNode }) => <dl className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-md border bg-line lg:grid-cols-4">{children}</dl>;
const Foot = ({ children }: { children: React.ReactNode }) => <div className="mt-5 flex flex-wrap items-center gap-2">{children}</div>;
const Way = ({ now, then }: { now: number | null; then: number | null }) => <span className="flex items-center gap-2"><Score value={now} />{then !== null && <><span aria-hidden className="text-ink-3">→</span><Score value={then} /></>}</span>;

/** A fix that somebody else wrote. The reader sees why, what is done and what it may break, then says yes or no. */
function Review({ t, onDone, extra }: Card) {
  const q = useGet<PlanFull>(`/plans/${t.id}`, undefined, { keep: false }), p = q.data, person = usePerson(), n = useNames(), [back, setBack] = useState(false), [text, setText] = useState("");
  const act = useAct((v: { action: "approve" | "reject"; comment: string }) => api.post(`/plans/${t.id}/actions`, v), { done: (_, v) => (v.action === "approve" ? "Approved" : "Sent back"), then: () => { setBack(false); onDone(); } });
  if (q.error) return <Problem error={q.error} retry={() => q.refetch()} />;
  if (!p) return <Loading rows={6} className="p-5 md:p-6" />;
  return (
    <div className="p-5 md:p-6">
      <Head t={t} title={p.title} line={<>Written by {person(p.created_by)} for <Link href={`/records/${p.subject_id}`} className="font-medium text-ink hover:underline">{p.subject_name}</Link></>} />
      {p.reason && <p className="mt-4 max-w-[75ch] rounded-lg border px-4 py-3">{p.reason}</p>}
      <Facts>
        <Fact label="Score"><Way now={p.score_now} then={p.score_after} /></Fact><Fact label="Risk of the change">{{ low: "Low, easy to undo", medium: "Some, test it first", high: "High, can stop something" }[p.risk_level]}</Fact>
        <Fact label="Fixes">{plural(p.findings.length, "finding")}</Fact><Fact label="Also affected">{p.affected.length ? <span title={p.affected.map((a) => a.name).join(", ")}>{p.affected.length === 1 ? p.affected[0].name : named(p.affected, n)}</span> : "Nothing known"}</Fact>
      </Facts>
      <h3 className="mb-3 mt-5 text-ink-2">{plural(p.steps.length, "step")}, carried out by a person</h3>
      <ol className="space-y-2.5">{p.steps.slice(0, 4).map((s, i) => <li key={i} className="flex gap-3"><span aria-hidden className="num grid size-6 shrink-0 place-items-center rounded-full border text-sm text-ink-2">{i + 1}</span><span className="min-w-0 pt-px">{s.title}</span></li>)}</ol>
      {p.steps.length > 4 && <p className="mt-2.5 pl-9 text-sm text-ink-2">And {p.steps.length - 4} more</p>}
      <Foot><Button look="primary" busy={act.isPending && !back} disabled={!p.can_approve} onClick={() => act.mutate({ action: "approve", comment: "" })}><Check />Approve</Button><Button disabled={!p.can_approve} onClick={() => setBack(true)}><Undo2 />Send back</Button><LinkButton href={`/plans/${p.id}`} look="quiet">Open the fix</LinkButton>{extra}</Foot>
      {back && <Dialog open onClose={() => setBack(false)} title="Send it back" about="The writer changes it and sends it again." footer={<><Button onClick={() => setBack(false)}>Cancel</Button><Button look="primary" busy={act.isPending} disabled={!text.trim()} onClick={() => act.mutate({ action: "reject", comment: text })}>Send back</Button></>}><Field label="What has to change"><Textarea autoFocus rows={3} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} /></Field></Dialog>}
    </div>
  );
}
const named = (list: { type: string }[], n: ReturnType<typeof useNames>) => (new Set(list.map((x) => x.type)).size === 1 ? `${list.length} ${n.kind(list[0].type, list.length)}` : `${list.length} others`);

/** An approved fix with its steps, ticked here while the work is done on the platform. */
function Apply({ t, onDone, extra }: Card) {
  const q = useGet<PlanFull>(`/plans/${t.id}`, undefined, { keep: false }), p = q.data;
  const act = useAct((v: Record<string, unknown>) => api.post(`/plans/${t.id}/actions`, v), { done: (_, v) => (v.action === "applied" ? "Marked as carried out. The next read proves it." : null), then: (_, v) => { if (v.action === "applied") onDone(); } });
  if (q.error) return <Problem error={q.error} retry={() => q.refetch()} />;
  if (!p) return <Loading rows={6} className="p-5 md:p-6" />;
  const left = p.steps.filter((s) => !s.done_at).length;
  return (
    <div className="p-5 md:p-6">
      <Head t={t} title={p.title} line={<>Approved for <Link href={`/records/${p.subject_id}`} className="font-medium text-ink hover:underline">{p.subject_name}</Link>{t.detail?.startsWith("Due") && `, ${t.detail.toLowerCase().replace(/ (\w)/g, (_, c: string) => ` ${c.toUpperCase()}`)}`}</>} end={<Way now={p.score_now} then={p.score_after} />} />
      <div className="mt-6"><Steps steps={p.steps} busy={act.isPending} onDone={(step, done) => act.mutate({ action: "step", step, done })} /></div>
      <Foot><Button look="primary" busy={act.isPending} disabled={left > 0} title={left ? "Tick the steps first" : undefined} onClick={() => act.mutate({ action: "applied" })}><CircleCheck />I carried it out</Button><LinkButton href={`/plans/${p.id}`} look="quiet">Open the fix</LinkButton><span className="text-sm text-ink-2">{left ? `${left} of ${p.steps.length} steps left` : "All steps are ticked"}</span>{extra}</Foot>
    </div>
  );
}

function AlertCard({ t, onDone, extra }: Card) {
  const can = useCan()("write"), n = useNames(), q = useGet<FindingFull>(t.what === "critical_finding" && t.ref ? `/posture/findings/${t.ref}` : null, undefined, { keep: false }), f = q.data, [plan, setPlan] = useState(false);
  const act = useAct((action: "acknowledge" | "close") => api.post("/alerts/actions", { ids: [t.id], action }), { done: (_, a) => (a === "close" ? "Closed" : "Marked as seen"), then: onDone });
  const go = t.what === "sync_failed" && t.ref ? { href: `/integrations/${t.ref}`, label: "Open the connection" } : t.what === "exposed_secret" ? { href: "/exposure", label: "Open the secret" } : t.what === "anomaly" && t.subject_id ? { href: `/genome/${t.subject_id}`, label: "See what is unusual" } : t.subject_id ? { href: `/records/${t.subject_id}`, label: "Open it" } : null;
  return (
    <div className="p-5 md:p-6">
      <Head t={t} title={t.title} line={n.type(t.type) ? <>{n.type(t.type)}, {n.platform(t.platform)}</> : n.platform(t.platform)} end={<Severity value={t.severity} />} />
      {q.isLoading ? <Loading rows={4} className="mt-4 p-0" /> : f ? (
        <>
          <p className="mt-4 max-w-[75ch]">{f.detail && <b className="font-medium">{f.detail} </b>}{f.risk}</p>
          <Facts><Fact label="Score once fixed"><Way now={f.score} then={f.score_after} /></Fact><Fact label="Owner"><Owner team={f.owner_team} /></Fact><Fact label="Also affects">{f.affected_subjects.length ? plural(f.affected_subjects.length, "other") : "Nothing else"}</Fact><Fact label="Found">{ago(f.first_seen)}</Fact></Facts>
          <h3 className="mt-5 text-ink-2">How to fix it</h3><p className="mt-1 max-w-[75ch]">{f.fix}</p>
        </>
      ) : t.detail && <p className="mt-4 max-w-[75ch] rounded-lg border px-4 py-3">{t.detail}</p>}
      <Foot>
        {f && can && (f.plan && f.plan.status !== "not_fixed" ? <LinkButton look="primary" href={`/plans/${f.plan.id}`}><Wrench />Open fix #{f.plan.number}</LinkButton> : f.status === "open" && <Button look="primary" onClick={() => setPlan(true)}><Wrench />Make a fix</Button>)}
        {!f && go && <LinkButton look="primary" href={go.href}>{go.label}</LinkButton>}
        {can && <><Button busy={act.isPending} onClick={() => act.mutate("acknowledge")}><Check />Mark as seen</Button><Button look="quiet" disabled={act.isPending} onClick={() => act.mutate("close")}><X />Close</Button></>}{extra}
      </Foot>
      {plan && f && <PlanDialog ids={[f.id]} name={f.subject_name} subjects={1} onClose={() => setPlan(false)} />}
    </div>
  );
}

function AnomalyCard({ t, onDone, extra }: Card) {
  const q = useGet<PageOf<Anomaly>>("/anomalies", { principal_id: t.subject_id ?? "", status: "new", page_size: 50 }, { keep: false }), a = q.data?.data.find((x) => x.id === t.id), can = useCan()("write"), decide = useDecide(onDone);
  if (q.error) return <Problem error={q.error} retry={() => q.refetch()} />;
  if (q.isLoading) return <Loading rows={5} className="p-5 md:p-6" />;
  return (
    <div className="p-5 md:p-6">
      <Head t={t} title={a?.principal_name ?? t.title} line={t.title} end={<Severity value={t.severity} />} />
      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <div className="rounded-lg border px-4 py-3"><p className="text-sm text-ink-3">What happened</p><p className="mt-1 break-words font-medium">{a ? land(a, a.observed) : t.detail}</p>{a && <p className="text-sm text-ink-2">{plural(a.event_count, "call")}, last {ago(a.last_at)}</p>}</div>
        <div className="rounded-lg border bg-soft px-4 py-3"><p className="text-sm text-ink-3">What is usual</p><p className="mt-1 break-words">{a ? land(a, a.expected) : "Not known"}</p></div>
      </div>
      <Foot>{can && <><Button look="primary" busy={decide.isPending} onClick={() => decide.mutate({ ids: [t.id], action: "expected" })}><Check />That is expected</Button><Button disabled={decide.isPending} onClick={() => decide.mutate({ ids: [t.id], action: "suspicious" })}><OctagonAlert />Suspicious</Button></>}<LinkButton look="quiet" href={`/genome/${t.subject_id}`}>What it usually does</LinkButton>{extra}</Foot>
    </div>
  );
}

function LeakCard({ t, onDone, extra }: Card) {
  const q = useGet<PageOf<Leak>>("/exposure", { view: "review", page_size: 100 }, { keep: false }), r = q.data?.data.find((x) => x.id === t.id);
  const [ask, setAsk] = useState<"real" | "false_alarm" | null>(null);
  if (q.error) return <Problem error={q.error} retry={() => q.refetch()} />;
  if (q.isLoading) return <Loading rows={5} className="p-5 md:p-6" />;
  return (
    <div className="p-5 md:p-6">
      <Head t={{ ...t, platform: r?.credential?.platform ?? t.platform, type: r?.credential?.type ?? t.type }} title={r?.secret_type ?? t.title} line={r ? `${r.repository_path}, ${r.file_path}${r.line_number ? `, line ${r.line_number}` : ""}` : t.detail} end={<Severity value={t.severity} />} />
      {r && <Facts><Fact label="Piece of it"><code className="block truncate text-sm">{r.redacted}</code></Fact><Fact label="Works">{r.verification === "live" ? <Badge tone="bad">Still works</Badge> : r.verification === "dead" ? <Badge tone="good">No longer works</Badge> : "Not known"}</Fact><Fact label="Belongs to">{r.credential ? <Link className="block truncate hover:underline" href={`/records/${r.credential.holder_id ?? r.credential.id}`}>{r.credential.holder_name ?? r.credential.name}</Link> : "Not known"}</Fact><Fact label="Found">{ago(r.detected_at)}</Fact></Facts>}
      <Foot><Button look="primary" onClick={() => setAsk("real")}><OctagonAlert />It is real</Button><Button onClick={() => setAsk("false_alarm")}><X />False alarm</Button><LinkButton look="quiet" href="/exposure">All secrets</LinkButton>{extra}</Foot>
      {ask && <Decide ids={[t.id]} action={ask} onClose={(done) => { setAsk(null); if (done) onDone(); }} />}
    </div>
  );
}
const CARDS = { plan_review: Review, plan_apply: Apply, alert: AlertCard, anomaly: AnomalyCard, leak: LeakCard };

/** Everything that waits for a person, one at a time, decided without leaving the page. */
export function Deck({ items, waiting, calm }: { items: Home["todo"]; waiting: number; /** What stands here when nothing waits from the start. */ calm?: React.ReactNode }) {
  const [gone, setGone] = useState<string[]>([]), [later, setLater] = useState<string[]>([]), [at, setAt] = useState(""), box = useRef<HTMLElement>(null), row = useRef<HTMLUListElement>(null);
  const open = items.filter((x) => !gone.includes(key(x))), queue = [...open.filter((x) => !later.includes(key(x))), ...open.filter((x) => later.includes(key(x)))];
  const now = queue.find((x) => key(x) === at) ?? queue[0], i = now ? queue.indexOf(now) : -1, total = Math.max(queue.length, waiting);
  const go = (n: number) => { const x = queue[(n + queue.length) % queue.length]; if (x) setAt(key(x)); }, next = () => { const x = queue[i + 1] ?? queue[0]; return x && x !== now ? key(x) : ""; };
  const done = () => { const to = next(); setGone((g) => [...g, key(now)]); setAt(to); box.current?.scrollIntoView({ block: "nearest" }); };
  const putOff = () => { const to = next(); setLater((l) => [...l.filter((k) => k !== key(now)), key(now)]); setAt(to); };
  useEffect(() => { const el = row.current, on = el?.querySelector<HTMLElement>("[aria-current]"); if (el && on) el.scrollLeft = on.offsetLeft - 24; }, [at]);
  const move = useRef<(n: number) => void>(() => {});
  useEffect(() => { move.current = (n) => queue.length > 1 && go(i + n); });
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest("input,textarea,select,[role=dialog]")) return; if (e.key === "j") move.current(1); if (e.key === "k") move.current(-1); };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, []);
  if (!now && !gone.length && calm) return calm;
  if (!now) return (
    <section aria-label="Your decisions" className="rounded-lg border bg-surface">
      <Empty icon={CircleCheck} title={gone.length ? `All done, ${plural(gone.length, "decision")} made` : "Nothing needs you right now"} className="py-14" action={<LinkButton href="/findings">See open findings</LinkButton>}>New alerts, fixes to approve and unusual behaviour show up here.</Empty>
    </section>
  );
  const One = CARDS[now.kind], skip = queue.length > 1 && <Button look="quiet" className="max-sm:hidden" onClick={putOff}><Clock3 />Later</Button>;
  return (
    <section ref={box} aria-label="Your decisions" className="min-w-0 scroll-mt-20 rounded-lg border bg-surface">
      <div className="flex items-center gap-3 border-b py-3 pl-5 pr-3 md:pl-6">
        <span className="size-2 shrink-0 rounded-full bg-wait" aria-hidden />
        <span className="min-w-0 flex-1 truncate font-medium">{what(now)}<span className="font-normal text-ink-2 max-sm:hidden">, {ago(now.at)}</span></span>
        <span className="num text-sm text-ink-2" aria-live="polite">{i + 1} of {int(total)}</span>
        {queue.length > 1 && <span className="flex"><IconButton label="Previous (K)" onClick={() => go(i - 1)}><ChevronLeft /></IconButton><IconButton label="Next (J)" onClick={() => go(i + 1)}><ChevronRight /></IconButton></span>}
      </div>
      <div key={key(now)} className="fade-in"><One t={now} onDone={done} extra={skip} /></div>
      {queue.length > 1 && (
        <ul ref={row} className="relative flex gap-1.5 overflow-x-auto border-t p-3 md:px-4 [scrollbar-width:thin]" aria-label="Up next">
          {queue.map((x) => <li key={key(x)} className="shrink-0"><button type="button" aria-current={x === now || undefined} onClick={() => setAt(key(x))} className={cn("item flex w-56 items-center gap-3 rounded-md px-2.5 py-2 text-left transition-colors", x === now ? "bg-active" : "hover:bg-sunken")}><PlatformTile name={x.platform} type={x.type} className="size-8" /><span className="min-w-0"><span className="block truncate font-medium">{x.title}</span><span className="block truncate text-sm text-ink-2">{later.includes(key(x)) ? "Later" : what(x)}</span></span></button></li>)}
        </ul>
      )}
    </section>
  );
}
