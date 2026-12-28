"use client";
import { ArrowRightIcon, ArrowUUpLeftIcon, ClockIcon, DownloadSimpleIcon, HandPalmIcon, KeyIcon, LightningIcon, ProhibitIcon, UsersIcon, WarningIcon } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { Check, Circle, Equal, LoaderCircle, Stethoscope, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, type ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { ago, dateTime, plural, time } from "@/lib/format";
import { useAct, useGet, useMe } from "@/lib/hooks";
import type { Act, CheckResult, ConnectionFull, FixAccess, PlanFull, PlanRun, QuickFix } from "@/lib/types";
import { PlatformTile } from "./brand";
import { Command } from "./command";
import { Status, usePerson } from "./labels";
import { Badge, Button, Checkbox, Dialog, Empty, Field, Input, LinkButton, Loading, Note, Panel, Problem, Rows, Segmented, Select, Switch, Textarea, Tile, type Row, type Tone } from "./ui";

export const RISKS: Record<string, [name: string, say: string, hue: number, tone: Tone]> = { low: ["Low risk", "Easy to undo.", 145, "good"], medium: ["Some risk", "Test it first, then carry it out.", 62, "wait"], high: ["High risk", "It can stop something that is in use.", 25, "bad"] };

/** What is there now, and what is there afterwards. A long list starts short. */
export function Changes({ items, done, back, className }: { items: Act["changes"]; done?: boolean; /** Put back to how it was: that is not a good or a bad thing. */ back?: boolean; className?: string }) {
  const [all, setAll] = useState(false), few = 6, shown = all || items.length <= few + 1 ? items : items.slice(0, few);
  return (
    <div className={cn("overflow-hidden rounded-lg border", className)}>
      <ul className="divide-y">{shown.map((c, i) => (
        <li key={i} className="grid gap-x-4 gap-y-1.5 px-4 py-3 @container sm:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] sm:items-center">
          <span className="min-w-0 wrap-anywhere text-ink-2">{c.label}</span>
          <span className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1"><span className={cn("min-w-0 wrap-anywhere", done ? "text-ink-3 line-through" : "")}><span className="sr-only">{done ? "Before: " : "Now: "}</span>{c.before || "Nothing"}</span><ArrowRightIcon aria-hidden className="size-4 shrink-0 text-ink-3" /><span className={cn("min-w-0 rounded-sm px-2 py-0.5 font-medium wrap-anywhere", back ? "bg-soft" : "bg-good-soft text-good-ink")}><span className="sr-only">Then: </span>{c.after}</span></span>
        </li>))}</ul>
      {items.length > few + 1 && <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className="w-full border-t px-4 py-2.5 text-left text-sm text-ink-2 transition-colors hover:bg-sunken hover:text-ink">{all ? "Show fewer" : `Show all ${items.length}`}</button>}
    </div>
  );
}
const usedSay = (at: string | null, kind = "It was last used") => (at ? `${kind} ${ago(at)}` : "No use is known");
const facts = (a: Act): Row[] => [["What may stop", a.stops, WarningIcon], ["Last use", usedSay(a.used_at), ClockIcon], ["Take it back", a.undo || "Not possible. What is gone has to be made new.", a.undo ? ArrowUUpLeftIcon : ProhibitIcon]];
const who = (n: number) => (n === 0 ? "Nobody has to approve this. It starts at once." : `${n === 1 ? "One other person has" : `${n} other people have`} to approve it. Then it runs by itself.`);

/** What one click will do, before anything happens. The reader sees each change, what it may stop, and who has to agree. */
export function QuickDialog({ ids, onClose, onGuided }: { ids: string[]; onClose: () => void; /** For those that only a person can fix. */ onGuided?: (ids: string[]) => void }) {
  const router = useRouter(), [pick, setPick] = useState<Record<string, string>>({}), [off, setOff] = useState<string[]>([]), [reason, setReason] = useState("");
  const q = useQuery<{ fixes: QuickFix[] }, ApiError>({ queryKey: ["/fixes/preview", ids, pick], queryFn: () => api.post("/fixes/preview", { finding_ids: ids, choices: pick }), placeholderData: (d) => d, staleTime: 0 });
  const all = q.data?.fixes ?? [], ready = all.filter((x) => x.state === "ready"), rest = all.filter((x) => x.state !== "ready"), on = ready.filter((x) => !off.includes(x.finding_id)), one = ids.length === 1 ? all[0] : undefined, wait = Math.max(0, ...on.map((x) => x.approvals)), guided = rest.filter((x) => x.state === "by_hand" || x.state === "off").map((x) => x.finding_id);
  const save = useAct(() => api.post<{ plans: { id: string }[] }>("/plans", { finding_ids: on.map((x) => x.finding_id), way: "one_click", choices: pick, reason, submit: true }), {
    done: (r) => (wait === 0 ? "Started" : `${r.plans.length === 1 ? "Sent" : `${r.plans.length} fixes sent`} for approval`), then: (r) => { onClose(); router.push(r.plans.length === 1 ? `/plans/${r.plans[0].id}` : "/plans"); } });
  return (
    <Dialog open side onClose={onClose} face={one ? <PlatformTile name={one.platform} type={one.type} className="size-12" /> : <Tile icon={LightningIcon} className="size-12" />} title={one?.act?.title ?? (one ? one.rule_name : `Fix ${plural(ids.length, "finding")} in one click`)} about={one ? <>On <span className="font-medium text-ink wrap-anywhere">{one.subject_name}</span>, {one.connection_name}</> : "Each change is made on the platform by this service, with an access of its own."}
      footer={<><Button onClick={onClose}>Cancel</Button><Button look="primary" busy={save.isPending} disabled={!on.length || q.isPlaceholderData} onClick={() => save.mutate()}><LightningIcon weight="fill" />{wait === 0 && on.length ? "Fix it now" : "Send for approval"}{on.length > 1 && ` (${on.length})`}</Button></>}>
      {q.error ? <Problem error={q.error} retry={() => q.refetch()} className="mx-0" /> : !q.data ? <Loading rows={6} className="p-0" /> : one ? (one.state !== "ready" || !one.act ? <Unready x={one} onGuided={onGuided} /> : <One x={one} onPick={(id) => setPick({ ...pick, [one.finding_id]: id })} />) : (
        <>
          {ready.length > 0 && <ul className="space-y-2.5">{ready.map((x) => { const no = off.includes(x.finding_id); return (
            <li key={x.finding_id} className={cn("rounded-lg border transition-colors", no && "bg-soft")}>
              <div className="flex items-start gap-3 px-4 py-3.5"><Checkbox hidden label={`Fix ${x.subject_name}`} checked={!no} onChange={(v) => setOff(v ? off.filter((k) => k !== x.finding_id) : [...off, x.finding_id])} /><div className="min-w-0 flex-1"><p className="font-medium wrap-anywhere">{x.act!.title}</p><p className="text-sm text-ink-2 wrap-anywhere">{x.subject_name}, {x.connection_name}</p></div><Badge tone={RISKS[x.act!.risk_level][3]}>{RISKS[x.act!.risk_level][0]}</Badge></div>
              {!no && <details className="group/d border-t"><summary className="cursor-pointer select-none px-4 py-2.5 text-sm text-ink-2 transition-colors hover:text-ink">What changes, and what may stop</summary><div className="px-4 pb-4"><Choose x={x} onPick={(id) => setPick({ ...pick, [x.finding_id]: id })} /><Changes items={x.act!.changes} /><Rows className="mt-4 gap-y-3" items={facts(x.act!)} /></div></details>}
            </li>); })}</ul>}
          {rest.length > 0 && <section className={ready.length ? "mt-7" : ""}><h3 className="mb-1 text-md">{ready.length ? "Not in one click" : "None of these can be fixed in one click"}</h3><ul className="divide-y">{rest.map((x) => <li key={x.finding_id} className="flex gap-3 py-3"><HandPalmIcon aria-hidden className="mt-0.5 size-5 shrink-0 text-ink-3" /><div className="min-w-0"><p className="font-medium wrap-anywhere">{x.rule_name}<span className="font-normal text-ink-2"> on {x.subject_name}</span></p><p className="text-sm text-ink-2">{x.why}</p></div></li>)}</ul>{onGuided && guided.length > 0 && <Button size="sm" className="mt-2" onClick={() => onGuided(guided)}>Make {plural(guided.length, "guided fix", "guided fixes")}</Button>}</section>}
        </>)}
      {on.length > 0 && !q.error && (
        <div className="mt-7 space-y-4 border-t pt-6">
          {wait > 0 && <Field label="Why now" optional help="The person who approves reads this."><Textarea rows={3} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>}
          <p className="flex gap-3 text-ink-2"><UsersIcon aria-hidden className="mt-0.5 size-5 shrink-0 text-ink-3" /><span>{ids.length > 1 && wait > 0 && on.some((x) => x.approvals !== wait) ? "Some of these need more approvals than others. Each one runs as soon as it has its own." : who(wait)} The next complete read proves that it worked.</span></p>
          {on.some((x) => x.is_example) && <p className="flex gap-3 text-ink-2"><LightningIcon aria-hidden className="mt-0.5 size-5 shrink-0 text-ink-3" /><span>This is example data. Nothing outside of this workspace is changed.</span></p>}
        </div>)}
    </Dialog>
  );
}
function One({ x, onPick }: { x: QuickFix; onPick: (id: string) => void }) {
  const a = x.act!, r = RISKS[a.risk_level];
  return <><Choose x={x} onPick={onPick} /><h3 className="mb-3 text-md">What changes</h3><Changes items={a.changes} /><Rows className="mt-6 gap-y-4 sm:grid-cols-[9.5rem_1fr]" items={[["Risk", <span key="r" className="flex flex-wrap items-center gap-x-2.5 gap-y-1"><Badge tone={r[3]}>{r[0]}</Badge>{a.risk_level === "high" && a.used_at && <span className="text-sm text-ink-2">It is in use</span>}</span>, WarningIcon], ...facts(a).map(([k, v, s]) => [k, v, s === WarningIcon ? HandPalmIcon : s] as Row)]} /></>;
}
/** With several keys a person can say which one goes. The one used least lately is chosen first. */
const Choose = ({ x, onPick }: { x: QuickFix; onPick: (id: string) => void }) => x.choices && x.choices.length > 1 ? <Field label="Which key is switched off" className="mb-5"><Select value={x.chosen} onChange={(e) => onPick(e.target.value)}>{x.choices.map((k) => <option key={k.id} value={k.id}>{k.label}, {k.used_at ? `used ${ago(k.used_at)}` : "never used"}</option>)}</Select></Field> : null;
function Unready({ x, onGuided }: { x: QuickFix; onGuided?: (ids: string[]) => void }) {
  return <Empty icon={HandPalmIcon} title={x.state === "off" ? "Not set up yet" : x.state === "planned" ? "Already under way" : x.state === "closed" ? "Nothing to do" : "A person has to do this"} className="py-8" action={<span className="flex flex-wrap justify-center gap-2">{x.state === "off" && <LinkButton href={`/integrations/${x.connection_id}?tab=fixes`}>Set it up</LinkButton>}{onGuided && ["off", "by_hand"].includes(x.state) && <Button look="primary" onClick={() => onGuided([x.finding_id])}>Start guided fix</Button>}</span>}>{x.why}</Empty>;
}

/* ---- on the page of a fix ------------------------------------------------------------------- */
const SIGN: Record<string, [icon: React.ComponentType<{ className?: string }>, cls: string, say: string]> = { waiting: [Circle, "text-ink-3", "Not started"], running: [LoaderCircle, "border-brand text-brand-ink [&>svg]:animate-spin motion-reduce:[&>svg]:animate-none", "Under way"], done: [Check, "border-transparent bg-good-soft text-good-ink", "Done"], same: [Equal, "border-transparent bg-soft text-ink-2", "Was like this already"], failed: [X, "border-transparent bg-bad-soft text-bad-ink", "Failed"] };
export const moving = (r?: { status: string } | null) => r?.status === "queued" || r?.status === "running";

/** Each change with how it went. While it runs, the page looks again every two seconds. */
export function QuickPanel({ p }: { p: PlanFull }) {
  const run = p.runs[0] as PlanRun | undefined, fix = p.runs.find((r) => r.kind === "fix"), steps = (run ?? fix)?.steps, back = run?.kind === "undo";
  return (
    <Panel title="What changes" about={moving(run) ? (run!.status === "queued" ? "Starts in a moment." : back ? "It is being taken back now." : "It is being carried out now.") : run ? `${back ? "Taken back" : "Carried out"} by this service, ${ago(run.finished_at ?? run.requested_at)}.` : "This service makes the change by itself, as soon as it is approved."}
      actions={run && <Status value={run.status === "queued" ? "queued" : run.status === "running" ? (back ? "undoing" : "fixing") : run.status === "done" ? (back ? "undone" : "done") : run.status === "failed" ? "stopped" : "cancelled"} />}>
      <ol className="space-y-5">{p.acts.map((a, i) => { const s = steps?.[i], [Icon, cls, say] = SIGN[s?.status ?? "waiting"] ?? SIGN.waiting; return (
        <li key={i} className="flex gap-4">
          <span aria-hidden className={cn("grid size-8 shrink-0 place-items-center rounded-full border", cls)}><Icon className="size-4" /></span>
          <div className="min-w-0 flex-1">
            <p className="pt-1 font-medium wrap-anywhere">{a.title}<span className="font-normal text-ink-2">{a.job.name !== p.subject_name && ` for ${a.job.name}`}</span><span className="sr-only">, {say}</span></p>
            <Changes className="mt-3" items={back && s?.status === "done" ? a.changes.map((c) => ({ ...c, before: c.after, after: c.before })) : a.changes} done={s?.status === "done"} back={back} />
            {s?.status === "same" && <p className="mt-2 text-sm text-ink-2">{back ? "Nothing had been changed here." : "The platform was like this already. Nothing was changed."}</p>}
            {s?.error && <Note tone="bad" icon={X} className="mt-3">{s.error}</Note>}
            {!!s?.calls.length && <details className="mt-3"><summary className="w-fit cursor-pointer select-none text-sm text-ink-2 transition-colors hover:text-ink">What was done on the platform</summary><Calls calls={s.calls} /></details>}
            {!run && <Rows className="mt-4 gap-y-3" items={facts(a)} />}
          </div>
        </li>); })}</ol>
      {run?.status === "failed" && run.error && !run.steps.some((s) => s.error) && <Note tone="bad" icon={X} className="mt-5">{run.error}</Note>}
      {p.runs.length > 1 && <Earlier runs={p.runs.slice(1)} />}
    </Panel>
  );
}
const Calls = ({ calls }: { calls: PlanRun["steps"][number]["calls"] }) => <ol className="mt-2 divide-y rounded-md border bg-soft">{calls.map((c, i) => <li key={i} className="flex flex-wrap items-baseline gap-x-3 px-3.5 py-2 text-sm"><span className="num text-ink-3">{time(c.at)}</span><span className="min-w-0 flex-1 basis-48 wrap-anywhere">{c.what}</span>{c.request && <code title="Number of the request on the platform" className="max-w-full truncate text-ink-3">{c.request}</code>}</li>)}</ol>;
function Earlier({ runs }: { runs: PlanRun[] }) {
  const person = usePerson();
  return <details className="mt-6 border-t pt-4"><summary className="w-fit cursor-pointer select-none text-ink-2 transition-colors hover:text-ink">{plural(runs.length, "earlier run")}</summary><ul className="mt-3 space-y-4">{runs.map((r) => <li key={r.id}><p className="flex flex-wrap items-center gap-x-2.5 gap-y-1"><Status value={r.status === "done" ? (r.kind === "undo" ? "undone" : "done") : r.status === "failed" ? "stopped" : "cancelled"} /><span className="text-sm text-ink-2">{dateTime(r.requested_at)}, asked by {person(r.requested_by)}</span></p>{r.error && <p className="mt-1 text-ink-2 wrap-anywhere">{r.error}</p>}{r.steps.some((s) => s.calls.length) && <Calls calls={r.steps.flatMap((s) => s.calls)} />}</li>)}</ul></details>;
}

/* ---- on the page of a connection ------------------------------------------------------------ */
const save2 = (name: string, text: string) => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" })); a.download = name; a.click(); URL.revokeObjectURL(a.href); };

/** Whether this service may change this platform, what exactly, and with which access. */
export function FixSettings({ c, can }: { c: ConnectionFull; can: boolean }) {
  const q = useGet<FixAccess>(`/connections/${c.id}/fixes`, undefined, { keep: false }), a = q.data;
  const save = useAct((v: { enabled?: boolean; allowed_actions?: string[] }) => api.put<FixAccess>(`/connections/${c.id}/fixes`, v), { done: (_, v) => (v.enabled === undefined ? "Saved" : v.enabled ? "One-click fixes are on" : "One-click fixes are off") });
  if (q.error) return <Problem error={q.error} retry={() => q.refetch()} className="mx-0" />;
  if (!a) return <Loading rows={6} className="p-0" />;
  if (!a.supported) return <Panel><Empty icon={HandPalmIcon} title="Guided fixes only" className="py-10" action={<LinkButton href={`/findings?connection=${c.id}`}>Open the findings</LinkButton>}>Nothing on this platform can be changed safely with one call. Every finding has the steps for a person instead.</Empty></Panel>;
  const works = a.is_example || (!!a.ref && !!a.check?.length && a.check.every((s) => s.ok)), allowed = a.actions.filter((x) => x.allowed).map((x) => x.key), fixable = a.actions.filter((x) => x.allowed).reduce((n, x) => n + x.open_findings, 0);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(22rem,1fr)]">
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
        <Panel>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3"><Tile icon={LightningIcon} hue={a.enabled ? 145 : undefined} className="size-11" /><div className="min-w-0 flex-1 basis-60"><p className="text-md font-medium">{a.enabled ? "One-click fixes are on" : "One-click fixes are off"}</p><p className="text-ink-2">{a.enabled ? (fixable ? `${plural(fixable, "open finding")} can be fixed from here right now.` : "Nothing that is open can be fixed this way right now.") : works ? "The access works. Switch it on to use it." : "Give it an access of its own first. The one that reads is never used for this."}</p></div>
            {can && <Button look={a.enabled ? "plain" : "primary"} busy={save.isPending && save.variables?.enabled !== undefined} disabled={!a.enabled && !works} onClick={() => save.mutate({ enabled: !a.enabled })}>{a.enabled ? "Switch off" : "Switch on"}</Button>}</div>
        </Panel>
        <Panel title="What may be changed" about="Only these changes exist. Each one goes through the approvals on the right." body="p-0">
          <ul className="divide-y border-t">{a.actions.map((x) => (
            <li key={x.key} className="px-5 py-4"><div className="flex flex-wrap items-start gap-x-4 gap-y-2"><div className="min-w-0 flex-1 basis-64"><Switch checked={x.allowed} disabled={!can || save.isPending} label={x.name} help={x.about} onChange={(v) => save.mutate({ allowed_actions: v ? [...allowed, x.key] : allowed.filter((k) => k !== x.key) })} /></div><span className="flex items-center gap-2 max-sm:pl-12">{x.open_findings > 0 && <Badge>{plural(x.open_findings, "finding")}</Badge>}<Badge tone={RISKS[x.risk_level][3]}>{RISKS[x.risk_level][0]}</Badge></span></div>
              <details className="ml-12 mt-2"><summary className="w-fit cursor-pointer select-none text-sm text-ink-2 transition-colors hover:text-ink">What may stop, undo and rights</summary><Rows className="mt-3 gap-y-3" items={[["What may stop", x.stops, HandPalmIcon], ["Take it back", x.undo || "Not possible", x.undo ? ArrowUUpLeftIcon : ProhibitIcon], ["Needs", <span key="n" className="flex flex-wrap gap-1.5">{x.needs.map((y) => <code key={y} className="break-all rounded-sm bg-soft px-1.5 py-0.5 text-sm">{y}</code>)}</span>, KeyIcon]]} /></details></li>))}</ul>
        </Panel>
      </div>
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
        {a.is_example ? <Panel title="Access"><p className="text-ink-2">This is example data. A fix changes only this example, so it needs no access. On a real connection you create an account with a few rights here, and test it.</p></Panel> : <Access key={a.ref} c={c} a={a} can={can} />}
        <Panel title="Approvals" about="How many people besides the writer have to agree"><FixApprovals c={c} can={can} /></Panel>
      </div>
    </div>
  );
}
/** Three steps: make the access on the platform, say where it is, test it. */
function Access({ c, a, can }: { c: ConnectionFull; a: FixAccess; can: boolean }) {
  const slug = useMe().data?.workspace.slug ?? "", role = a.setup?.kind === "role", prefix = role ? "" : `env:NHI_FIXER_${slug.toUpperCase().replace(/-/g, "_")}__`, [ref, setRef] = useState(a.ref), good = !!a.check?.length && a.check.every((s) => s.ok);
  const test = useAct(async () => { if (ref !== a.ref) await api.put(`/connections/${c.id}/fixes`, { ref }); return ref ? api.post<FixAccess>(`/connections/${c.id}/fixes/check`, {}) : null; }, { done: (r) => (!r ? "Access removed" : r.check?.every((s) => s.ok) ? "The access works" : null) });
  if (!a.setup) return null;
  return (
    <Panel title="Access" about="An account of its own, with only the rights the chosen changes need.">
      <ol className="space-y-6">
        <Stage n={1} title={`Create it on the platform`}><p className="text-ink-2">{a.setup.note}</p><details className="mt-2"><summary className="w-fit cursor-pointer select-none text-sm font-medium">Show {a.setup.file}</summary><div className="max-h-80 overflow-auto"><Command label="file">{a.setup.text}</Command></div></details><Button size="sm" className="mt-2.5" onClick={() => save2(a.setup!.file, a.setup!.text)}><DownloadSimpleIcon />Download</Button></Stage>
        <Stage n={2} title={role ? "Enter the role" : "Say where it is kept"}><Field label={role ? "ARN of the role" : "Name of the variable or file on the server"} help={role ? "The external ID in the template belongs to this connection only." : <>Never the secret itself. It begins with <code className="break-all">{prefix || "env:"}</code></>}><Input disabled={!can} value={ref} onChange={(e) => setRef(e.target.value.trim())} placeholder={a.setup.hint} spellCheck={false} /></Field></Stage>
        <Stage n={3} title="Test it" last><p className="text-ink-2">It signs in and looks at its own rights. Nothing is changed.</p>{can && <Button size="sm" className="mt-2.5" busy={test.isPending} disabled={!ref && !a.ref} onClick={() => test.mutate()}><Stethoscope />{!ref && a.ref ? "Remove the access" : ref !== a.ref ? "Save and test" : "Test again"}</Button>}{!!a.check?.length && <div className="mt-4 rounded-md border px-4 py-3.5"><p className="mb-3 text-sm text-ink-2">{good ? "Everything is fine" : "Something is missing"}, tested {ago(a.checked_at)}</p><Results steps={a.check} /></div>}</Stage>
      </ol>
    </Panel>
  );
}
const Stage = ({ n, title, last, children }: { n: number; title: string; last?: boolean; children: React.ReactNode }) => <li className="relative flex gap-4">{!last && <span aria-hidden className="absolute -bottom-5 left-[13px] top-9 w-px bg-line" />}<span aria-hidden className="num grid size-7 shrink-0 place-items-center rounded-full border bg-surface text-sm font-medium">{n}</span><div className="min-w-0 flex-1 pt-0.5"><p className="mb-1 font-medium">{title}</p>{children}</div></li>;
const Results = ({ steps }: { steps: CheckResult["steps"] }) => <ul className="space-y-2.5">{steps.map((s) => <li key={s.title} className="flex gap-2.5">{s.ok ? <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-good" /> : <X aria-hidden className="mt-0.5 size-4 shrink-0 text-bad" />}<div className="min-w-0"><p>{s.title}<span className="sr-only">{s.ok ? ", worked" : ", failed"}</span></p>{s.detail && <p className="text-sm text-ink-2 wrap-anywhere">{s.detail}</p>}</div></li>)}</ul>;

/** Only a one-click fix of a low risk can do without: 0 is not offered for anything else. */
export function FixApprovals({ c, can }: { c: ConnectionFull; can: boolean }) {
  const save = useAct((v: Record<string, number>) => api.patch(`/connections/${c.id}`, { required_approvals: v }), { done: "Saved" });
  return (
    <>
      <ul className="divide-y">{([["low", "Easy to undo"], ["medium", "Something could have to be restarted"], ["high", "Something can stop working"]] as const).map(([k, about]) => { const n = c.required_approvals?.[k] ?? 1; return <li key={k} className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0"><div className="min-w-0 flex-1"><p className="font-medium">{RISKS[k][0]}</p><p className="text-sm text-ink-2">{about}</p></div>{can ? <Segmented label={`Approvals for ${RISKS[k][0].toLowerCase()}`} value={String(n)} onChange={(v) => save.mutate({ ...c.required_approvals, [k]: Number(v) })} items={(k === "low" ? ["0", "1", "2", "3"] : ["1", "2", "3"]).map((x) => ({ key: x, label: x }))} /> : <span className="num">{n}</span>}</li>; })}</ul>
      <p className="mt-4 border-t pt-4 text-sm text-ink-2">{c.required_approvals?.low === 0 ? "One-click fixes of a low risk run at once, without a second person. Guided fixes still need one." : "With 0, one-click fixes of a low risk run at once. Everything else always needs a second person."}</p>
    </>
  );
}
export const QuickLink = ({ f }: { f: { connection_id: string } }) => <Link href={`/integrations/${f.connection_id}?tab=fixes`} className="font-medium underline-offset-2 hover:underline">Set it up</Link>;
