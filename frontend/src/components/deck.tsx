"use client";
import { Changes } from "./quick";
import { Check, ChevronLeft, ChevronRight, CircleCheck, Clock3, OctagonAlert, Undo2, Wrench, X } from "lucide-react";
import { DnaIcon, KeyIcon, SirenIcon, StampIcon, WrenchIcon, type Icon } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { ago, int, plural } from "@/lib/format";
import { useAct, useCan, useGet, useNames } from "@/lib/hooks";
import type { Anomaly, Can, FindingFull, Home, LeakFull, PageOf, PlanFull, Todo } from "@/lib/types";
import { land, useDecide } from "./anomaly";
import { PlatformTile } from "./brand";
import { PlanDialog, Steps } from "./finding";
import { Owner, Score, Severity, usePerson } from "./labels";
import { Decide } from "./leak";
import { Works } from "./leaks";
import { HoldButton } from "./motion";
import { button, Button, Dialog, Empty, Field, IconButton, LinkButton, Loading, Problem, Textarea } from "./ui";

const WHAT: Record<Todo["kind"], string> = { plan_review: "Fix to approve", plan_apply: "Fix to carry out", alert: "Alert", anomaly: "Unusual behaviour", leak: "Secret in source code" };
const ALERT: Record<string, string> = { critical_finding: "Critical finding", exposed_secret: "Secret in source code", anomaly: "Unusual behaviour", score_drop: "Score fell", expiring: "Expires soon", sync_failed: "Cannot be read" };
const what = (t: Todo) => (t.kind === "alert" ? ALERT[t.what] ?? "Alert" : WHAT[t.kind]);
const key = (t: Todo) => `${t.kind}:${t.id}`;
type Card = { t: Todo; onDone: () => void; extra: React.ReactNode };

/** Who or what it is about: face, name, one line, and how bad it is. */
const Head = ({ t, title, line, end }: { t: Todo; title: string; line: React.ReactNode; end?: React.ReactNode }) => (
  <div className="flex items-start gap-3.5">
    <PlatformTile name={t.platform} type={t.type} className="size-11" />
    <div className="min-w-0 flex-1"><h2 title={typeof title === "string" ? title : undefined} className="line-clamp-2 wrap-anywhere text-lg leading-6">{title}</h2><p className="mt-0.5 text-ink-2">{line}</p></div>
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
  const act = useAct((v: { action: "approve" | "reject"; comment: string }) => api.post(`/plans/${t.id}/actions`, v), { done: (_, v) => (v.action === "approve" ? (p?.way === "one_click" && p.approvals + 1 >= p.required_approvals ? "Approved. It is being carried out." : "Approved") : "Sent back"), then: () => { setBack(false); onDone(); } });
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
      {p.way === "one_click" ? <><h3 className="mb-3 mt-5 text-ink-2">Runs by itself as soon as it is approved</h3><div className="space-y-3">{p.acts.map((a, i) => <Changes key={i} items={a.changes} />)}</div><p className="mt-3 text-ink-2">{p.acts.map((a) => a.stops).filter((x, i, l) => l.indexOf(x) === i).join(" ")}</p></> : <><h3 className="mb-3 mt-5 text-ink-2">{plural(p.steps.length, "step")}, carried out by a person</h3>
      <ol className="space-y-2.5">{p.steps.slice(0, 4).map((s, i) => <li key={i} className="flex gap-3"><span aria-hidden className="num grid size-6 shrink-0 place-items-center rounded-full border text-sm text-ink-2">{i + 1}</span><span className="min-w-0 pt-px">{s.title}</span></li>)}</ol>
      {p.steps.length > 4 && <p className="mt-2.5 pl-9 text-sm text-ink-2">And {p.steps.length - 4} more</p>}</>}
      <Foot>{p.way === "one_click" && p.approvals + 1 >= p.required_approvals && !act.isPending ? <HoldButton className={button("primary", "md")} disabled={!p.can_approve} onDone={() => act.mutate({ action: "approve", comment: "" })}>Hold to approve and run</HoldButton> : <Button look="primary" busy={act.isPending && !back} disabled={!p.can_approve} onClick={() => act.mutate({ action: "approve", comment: "" })}><Check />Approve</Button>}<Button disabled={!p.can_approve} onClick={() => setBack(true)}><Undo2 />Send back</Button><LinkButton href={`/plans/${p.id}`} look="quiet">Open the fix</LinkButton>{extra}</Foot>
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
  if (p.way === "one_click") return (
    <div className="p-5 md:p-6">
      <Head t={t} title={p.title} line={<>The one-click fix for <Link href={`/records/${p.subject_id}`} className="font-medium text-ink hover:underline">{p.subject_name}</Link> stopped</>} end={<Way now={p.score_now} then={p.score_after} />} />
      {p.run?.error && <p className="mt-4 max-w-[75ch] rounded-lg border px-4 py-3 wrap-anywhere">{p.run.error}</p>}
      <Foot><Button look="primary" busy={act.isPending} onClick={() => act.mutate({ action: "run" })}>Try again</Button><Button disabled={act.isPending} onClick={() => act.mutate({ action: "by_hand" })}>Do it by hand instead</Button><LinkButton href={`/plans/${p.id}`} look="quiet">Open the fix</LinkButton>{extra}</Foot>
    </div>
  );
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
  const go = t.what === "sync_failed" && t.ref ? { href: `/integrations/${t.ref}`, label: "Open the connection" } : t.what === "exposed_secret" ? { href: t.ref ? `/exposure?open=${t.ref}` : "/exposure", label: "Open the secret" } : t.what === "anomaly" && t.subject_id ? { href: `/genome/${t.subject_id}`, label: "See what is unusual" } : t.subject_id ? { href: `/records/${t.subject_id}`, label: "Open it" } : null;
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
  const q = useGet<LeakFull>(`/exposure/${t.id}`, undefined, { keep: false }), r = q.data;
  const [ask, setAsk] = useState<"real" | "false_alarm" | null>(null);
  if (q.error) return <Problem error={q.error} retry={() => q.refetch()} />;
  if (q.isLoading) return <Loading rows={5} className="p-5 md:p-6" />;
  return (
    <div className="p-5 md:p-6">
      <Head t={{ ...t, platform: r?.credential?.platform ?? t.platform, type: r?.credential?.type ?? t.type }} title={r?.secret_type ?? t.title} line={r ? `${r.repository_path}, ${r.file_path}${r.line_number ? `, line ${r.line_number}` : ""}` : t.detail} end={<Severity value={t.severity} />} />
      {r?.line_preview && <code tabIndex={0} className="mt-4 block overflow-x-auto whitespace-pre rounded-lg border bg-soft px-4 py-3 text-[13px]">{r.line_preview}</code>}
      {r && <Facts>{!r.line_preview && <Fact label="Piece of it"><code className="block truncate text-sm">{r.redacted}</code></Fact>}<Fact label="Works"><Works value={r.verification} /></Fact>{r.line_preview && <Fact label="Added by">{r.author ?? "Not known"}</Fact>}<Fact label="Belongs to">{r.credential ? <Link className="block truncate hover:underline" href={`/records/${r.credential.holder_id ?? r.credential.id}`}>{r.credential.holder_name ?? r.credential.name}</Link> : "Not known"}</Fact><Fact label="Found">{ago(r.detected_at)}</Fact></Facts>}
      <Foot><Button look="primary" onClick={() => setAsk("real")}><OctagonAlert />It is real</Button><Button onClick={() => setAsk("false_alarm")}><X />Not a secret</Button><LinkButton look="quiet" href={`/exposure?open=${t.id}`}>What it opens</LinkButton>{extra}</Foot>
      {ask && <Decide ids={[t.id]} action={ask} onClose={(done) => { setAsk(null); if (done) onDone(); }} />}
    </div>
  );
}
const CARDS = { plan_review: Review, plan_apply: Apply, alert: AlertCard, anomaly: AnomalyCard, leak: LeakCard };

type Kind = Todo["kind"];
/** The kinds of work, each with the list behind it. What a person has no right to is not shown. */
const QUEUES: { kind: Kind; name: string; one: string; icon: Icon; all: string; count: keyof Home["waiting"]; need?: Can }[] = [
  { kind: "alert", name: "Alerts", one: "alert", icon: SirenIcon, all: "/notifications/alerts", count: "alerts" },
  { kind: "plan_review", name: "To approve", one: "fix to approve", icon: StampIcon, all: "/approvals", count: "plans_review", need: "approve" },
  { kind: "plan_apply", name: "To carry out", one: "fix to carry out", icon: WrenchIcon, all: "/plans?status=approved", count: "plans_apply", need: "write" },
  { kind: "anomaly", name: "Unusual", one: "unusual thing", icon: DnaIcon, all: "/genome?show=unusual", count: "anomalies", need: "write" },
  { kind: "leak", name: "Exposed", one: "exposed secret", icon: KeyIcon, all: "/exposure", count: "leaks", need: "exposure" },
];

/** Everything that waits for a person: the kinds of work with their numbers, and below them one thing at a time, decided without leaving the page. */
export function Deck({ h, title, about, calm }: { h: Home; title: string; about: React.ReactNode; /** What stands here when nothing waits from the start. */ calm?: React.ReactNode }) {
  const can = useCan(), [gone, setGone] = useState<string[]>([]), [later, setLater] = useState<string[]>([]), [at, setAt] = useState(""), [pick, setPick] = useState<Kind | "">(""), box = useRef<HTMLElement>(null);
  const open = h.todo.filter((x) => !gone.includes(key(x))), queue = [...open.filter((x) => !later.includes(key(x))), ...open.filter((x) => later.includes(key(x)))];
  const left = (k: Kind, n: number) => Math.max(n - gone.filter((g) => g.startsWith(k + ":")).length, open.filter((x) => x.kind === k).length, 0), rows = QUEUES.filter((q) => !q.need || can(q.need)).map((q) => ({ ...q, n: left(q.kind, h.waiting[q.count]) }));
  const now = queue.find((x) => key(x) === at) ?? queue.find((x) => x.kind === (pick || (h.waiting.critical_alerts ? "alert" : ""))) ?? queue[0], mine = now ? queue.filter((x) => x.kind === now.kind) : [], i = now ? mine.indexOf(now) : -1, here = rows.find((r) => r.kind === now?.kind);
  const after = mine.filter((x) => x !== now).slice(0, 2);
  const go = (n: number) => { const x = mine[(n + mine.length) % mine.length]; if (x) setAt(key(x)); };
  const next = () => { setPick(now.kind); const x = mine[i + 1] ?? mine[0]; setAt(x && x !== now ? key(x) : ""); };
  const done = () => { next(); setGone((g) => [...g, key(now)]); box.current?.scrollIntoView({ block: "nearest" }); };
  const putOff = () => { next(); setLater((l) => [...l.filter((k) => k !== key(now)), key(now)]); };
  const move = useRef<(n: number) => void>(() => {});
  useEffect(() => { move.current = (n) => mine.length > 1 && go(i + n); });
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest("input,textarea,select,[role=dialog]")) return; if (e.key === "j") move.current(1); if (e.key === "k") move.current(-1); };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, []);
  if (!now && !gone.length && calm) return calm;
  const One = now ? CARDS[now.kind] : null, skip = mine.length > 1 && <Button look="quiet" className="max-sm:hidden" onClick={putOff}><Clock3 />Later</Button>;
  return (
    <section ref={box} aria-label="What needs you" className="flex min-w-0 scroll-mt-20 flex-col overflow-hidden rounded-lg border bg-surface">
      <header className="px-5 pb-5 pt-5 md:px-6 md:pt-6"><h2 className="text-[1.5rem] font-medium leading-[2rem] tracking-[-0.016em] text-balance max-md:text-[1.3rem] max-md:leading-[1.7rem]">{now ? title : `All done, ${plural(gone.length, "decision")} made`}</h2><p className="mt-1 text-ink-2">{about}</p></header>
      <ul aria-label="Kinds of work" className="flex gap-px overflow-x-auto border-y bg-line [scrollbar-width:none]">
        {rows.map((r) => { const on = Boolean(now) && r.kind === now?.kind, has = queue.find((x) => x.kind === r.kind); return (
          <li key={r.kind} className="min-w-[7.5rem] flex-1 bg-surface"><button type="button" aria-pressed={on} disabled={!has} onClick={() => { setPick(r.kind); setAt(has ? key(has) : ""); }} className={cn("icon relative flex h-full w-full flex-col items-start px-4 py-3.5 text-left transition-colors md:first:pl-6", on ? "bg-brand-soft" : has ? "hover:bg-soft" : "cursor-default")}>
            <span className={cn("flex items-center gap-2 whitespace-nowrap text-sm", on ? "text-brand-ink" : "text-ink-2")}><r.icon weight={on ? "fill" : "regular"} className="size-[18px]" />{r.name}</span>
            <span className={cn("figure mt-1.5 flex items-center text-[1.375rem] leading-7", !r.n && "text-ink-3")}>{r.n ? int(r.n) : <Check className="size-5 text-good-ink" aria-label="Nothing waits" />}</span>
            {on && <span aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 bg-brand" />}
          </button></li>); })}
      </ul>
      {now && One !== null && here ? (
        <>
          <div key={key(now)} className="fade-in flex-1"><One t={now} onDone={done} extra={skip} /></div>
          {after.length > 0 && <ul aria-label="Next in line" className="border-t px-2.5 py-2 md:px-3.5">{after.map((x) => <li key={key(x)}><button type="button" onClick={() => setAt(key(x))} className="item flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-left transition-colors hover:bg-sunken"><PlatformTile name={x.platform} type={x.type} className="size-8" /><span className="min-w-0 flex-1 truncate">{x.title}</span><Severity value={x.severity} className="text-sm text-ink-2" /></button></li>)}</ul>}
          <footer className="flex items-center gap-2 border-t py-2 pl-5 pr-3 text-sm text-ink-2 md:pl-6"><span className="min-w-0 flex-1 truncate" aria-live="polite">{what(now)} <span className="num">{i + 1}</span> of <span className="num">{int(here.n)}</span>, {ago(now.at)}</span><LinkButton size="sm" look="quiet" href={here.all}>Open the list</LinkButton>{mine.length > 1 && <span className="flex"><IconButton label="Previous (K)" onClick={() => go(i - 1)}><ChevronLeft /></IconButton><IconButton label="Next (J)" onClick={() => go(i + 1)}><ChevronRight /></IconButton></span>}</footer>
        </>
      ) : <Empty icon={CircleCheck} title="Nothing waits any more" className="py-14" action={<LinkButton href="/findings">See open findings</LinkButton>}>New alerts, fixes to approve and unusual behaviour show up here.</Empty>}
    </section>
  );
}
