"use client";
import { ArrowRightIcon, CheckCircleIcon, ListMagnifyingGlassIcon } from "@phosphor-icons/react";
import { cn } from "@/lib/cn";
import { int, plural } from "@/lib/format";
import { Severity } from "../labels";
import { Badge, Button, Copy, Empty, IconButton, Panel, Table } from "../ui";
import { ArrowLeft } from "lucide-react";
import { ActorMark, between, Chain, Fact, iso, judged, JUDGED, lasted, RANK, short, useCase, utc, utcFull, Value, type Analysis, type Story } from "./kit";
import { letter } from "./timeline";

const impact = (s: Story) => s.business_impact?.level ? `${s.business_impact.level.replace(/ if confirmed$/i, "")} impact${/if confirmed/i.test(s.business_impact.level) ? ", if confirmed" : ""}` : "", severe = (s: Story) => /^(severe|critical|high)/i.test(s.business_impact?.level ?? ""), reasons = (s: Story) => (s.assessment?.reasons ?? []).map((r) => (typeof r === "string" ? r : r.text ?? "")).filter(Boolean);
const long = (s: Story) => lasted((Date.parse(s.last || s.first) - Date.parse(s.first)) / 1000);

/** Findings that belong together, told as what somebody did from the first step to the last. */
export function Incidents({ a, picked }: { a: Analysis; picked?: string }) {
  const { go } = useCase(), s = a.stories.find((x) => String(x.id) === picked), times = a.stories.flatMap((x) => [x.first, x.last || x.first]).sort();
  if (s) return <Incident a={a} s={s} />;
  if (!a.stories.length) return <div className="space-y-5"><Panel><Empty icon={CheckCircleIcon} title="No incidents" action={<Button size="sm" onClick={() => go("findings")}>Open the findings<ArrowRightIcon /></Button>}>No findings link up into an attack. Single findings are still listed under Findings.</Empty></Panel><Riskiest a={a} /></div>;
  return (
    <div className="space-y-5">
      <Panel body="p-0" className="overflow-hidden">
        <div className="grid grid-cols-2 gap-px bg-line lg:grid-cols-4">
          <Fact label="Incidents" value={a.stories.length} note={`${int(a.stories.filter((x) => x.label === "Confirmed").length)} confirmed`} />
          <Fact label="Lasted" value={lasted((Date.parse(times.at(-1)!) - Date.parse(times[0])) / 1000)} note={between(times[0], times.at(-1)!)} title="From the first step of the first incident to the last step of the last one, in UTC" />
          <Fact label="Addresses" value={new Set(a.stories.flatMap((x) => x.ips)).size} /><Fact label="Identities" value={new Set(a.stories.flatMap((x) => x.actors)).size} onClick={() => go("identities")} />
        </div>
        {judged(a).length > 0 && <p className="flex flex-wrap gap-x-6 gap-y-2 border-t px-5 py-3 text-ink-2">{judged(a).map(([k, n]) => <span key={k} className="flex items-center gap-2"><Badge tone={JUDGED[k] ?? "neutral"}>{k}</Badge><span className="num">{int(n)}</span></span>)}</p>}
      </Panel>
      <Panel title="Incidents" about="The worst first. Open one to follow it step by step." body="p-0" className="overflow-hidden">
        <ul className="divide-y border-t">{a.stories.map((x, i) => <li key={x.id}>
          <button type="button" onClick={() => go("incidents", { incident: String(x.id) })} className="item group flex w-full gap-4 px-5 py-5 text-left -outline-offset-2 transition-colors hover:bg-soft">
            <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-lg border bg-soft text-lg font-semibold">{letter(i)}</span>
            <span className="min-w-0 flex-1">
              <span className="mb-1 flex flex-wrap items-center gap-x-3 gap-y-1.5"><Severity value={x.severity} />{x.assessment?.verdict && <Badge tone={JUDGED[x.assessment.verdict] ?? "neutral"}>{x.assessment.verdict}</Badge>}{x.label && <Badge>{x.label}</Badge>}{impact(x) && <Badge tone={severe(x) ? "bad" : "neutral"}>{impact(x)}</Badge>}</span>
              <span className="block text-md">{x.title}</span>
              {(x.business_impact?.items ?? []).slice(0, 2).map((b, k) => <span key={k} className="block text-ink-2">{b.text ?? b.impact}</span>)}
              <span className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-3"><span className="num">{between(x.first, x.last || x.first)} UTC</span><span>{plural(x.steps.length, "step")}</span><span>{plural(x.actors.length, "identity", "identities")}</span><span>{plural(x.ips.length, "address", "addresses")}</span></span>
              <Chain items={x.tactics} className="mt-2" />
            </span>
            <ArrowRightIcon aria-hidden className="mt-3 size-4 shrink-0 text-ink-3 transition-transform group-hover:translate-x-0.5 max-sm:hidden" />
          </button></li>)}</ul>
      </Panel>
      <Riskiest a={a} />
    </div>
  );
}

function Riskiest({ a }: { a: Analysis }) {
  const { go } = useCase(), rows = (a.identity_risk ?? []).slice(0, 10);
  return rows.length > 0 && (
    <Panel title="Riskiest identities" about="Out of 100, from the findings and incidents they are part of" body="p-0" className="overflow-hidden">
      <Table label="Riskiest identities" head={["Identity", "Risk", { label: "Detections", className: "text-right", cut: 1 }, { label: "Incidents", className: "text-right", cut: 2 }]}>
        {rows.map((r) => <tr key={r.identity} onClick={() => go("findings", { q: r.identity })} className="cursor-pointer"><td><span className="flex items-center gap-3"><ActorMark actor={r.identity} /><span className="min-w-0"><button type="button" title={`${r.identity}\nShow its findings`} onClick={(e) => { e.stopPropagation(); go("findings", { q: r.identity }); }} className="block max-w-72 truncate text-left font-medium underline-offset-2 hover:underline">{short(r.identity)}</button>{r.flagged && <span className="block text-sm text-bad-ink">Needs a look first</span>}</span></span></td><td className="w-2/5"><span className="flex items-center gap-3"><span className="relative h-2 min-w-16 flex-1 overflow-hidden rounded-full bg-[var(--track)]"><span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.min(100, r.total)}%`, background: r.flagged ? "var(--bad)" : "var(--progress)" }} /></span><span className="num w-8 text-right font-medium">{int(r.total)}</span></span></td><td className="num text-right">{int(r.rules)}</td><td className="num text-right">{int(r.stories)}</td></tr>)}
      </Table>
    </Panel>
  );
}

function Incident({ a, s }: { a: Analysis; s: Story }) {
  const { go, finding } = useCase(), at = a.stories.indexOf(s), l = letter(at), why = reasons(s), steps = [...s.steps].sort((p, q) => p.time.localeCompare(q.time) || RANK[q.severity] - RANK[p.severity]), items = s.business_impact?.items ?? [];
  // A few seconds of room, so that a step and the calls right around it are inside.
  const events = () => go("events", { from: iso(Date.parse(s.first) - 60_000), to: iso(Date.parse(s.last || s.first) + 60_000), ...(s.ips.length === 1 ? { ip: s.ips[0] } : s.actors.length === 1 ? { actor: s.actors[0] } : {}) });
  return (
    <div className="space-y-5">
      <Panel body="p-0" className="overflow-hidden">
        <div className="flex flex-wrap items-start gap-4 px-6 py-6">
          <IconButton label="All incidents" onClick={() => go("incidents")} className="-ml-2"><ArrowLeft /></IconButton>
          <div className="min-w-0 flex-1 basis-80"><p className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5"><b className="font-semibold">Incident {l}</b><Severity value={s.severity} />{s.label && <Badge>{s.label}</Badge>}{impact(s) && <Badge tone={severe(s) ? "bad" : "neutral"}>{impact(s)}</Badge>}</p><h2 className="text-xl">{s.title}</h2><Chain items={s.tactics} className="mt-2" /></div>
          <Button onClick={events}><ListMagnifyingGlassIcon />Its events</Button>
        </div>
        <div className="grid grid-cols-2 gap-px border-t bg-line lg:grid-cols-4"><Fact label="Lasted" value={long(s)} note={between(s.first, s.last || s.first)} title={`${utcFull(s.first)} to ${utcFull(s.last || s.first)} UTC`} /><Fact label="Steps" value={s.steps.length} /><Fact label="Identities" value={s.actors.length} note={s.actors.map(short).join(", ")} /><Fact label="Addresses" value={s.ips.length} note={s.ips.join(", ")} /></div>
      </Panel>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <Panel title="What happened, step by step" about="In UTC. Open a step for its evidence and what to do." body="p-0" className="overflow-hidden">
          <ol className="border-t py-2">{steps.map((x, i) => { const day = i === 0 || steps[i - 1].time.slice(0, 10) !== x.time.slice(0, 10); return (
            <li key={`${x.finding_id}${i}`}><button type="button" onClick={() => finding(String(x.finding_id))} className="group flex w-full gap-4 px-5 text-left -outline-offset-2 transition-colors hover:bg-soft">
              <span className="num w-24 shrink-0 py-4 text-right text-sm text-ink-2 max-sm:w-14">{utc(x.time).slice(-5)}{day && <span className="block text-ink-3">{utc(x.time).slice(0, -7)}</span>}</span>
              <span aria-hidden className="relative flex w-3 shrink-0 justify-center"><span className={cn("absolute w-px bg-line-strong", i === 0 ? "top-6" : "top-0", i === steps.length - 1 ? "h-6" : "bottom-0")} /><Severity value={x.severity} bare className="relative z-10 mt-[1.35rem] self-start ring-4 ring-surface group-hover:ring-[var(--soft)]" /></span>
              <span className="min-w-0 flex-1 py-4"><span className="flex flex-wrap items-baseline gap-x-2"><b className="num text-sm font-medium text-ink-3">{l}{s.steps.indexOf(x) + 1}</b><span className="font-medium">{x.title}</span></span><span className="block text-ink-2">{x.summary}</span><span className="mt-1 block text-sm text-ink-3">{[x.tactic, x.events && plural(x.events, "event")].filter(Boolean).join(" · ")}</span></span>
            </button></li>); })}</ol>
        </Panel>
        <div className="space-y-5">
          {s.assessment?.verdict && <Panel title="How sure is this" actions={<Badge tone={JUDGED[s.assessment.verdict] ?? "neutral"}>{s.assessment.verdict}</Badge>}>{s.assessment.score !== undefined && <div className="mb-4"><p className="flex items-baseline justify-between"><span className="text-ink-2">Points to an attacker</span><span className="figure text-lg">{int(s.assessment.score)} of 100</span></p><span className="mt-2 block h-2 overflow-hidden rounded-full bg-[var(--track)]"><span className="block h-full rounded-full" style={{ width: `${Math.min(100, s.assessment.score)}%`, background: s.assessment.score >= 70 ? "var(--bad)" : s.assessment.score >= 40 ? "var(--wait)" : "var(--progress)" }} /></span></div>}<ul className="space-y-2">{why.map((r) => <li key={r} className="flex gap-3"><span aria-hidden className="mt-[0.6em] size-1.5 shrink-0 rounded-full bg-ink-3" />{r}</li>)}</ul></Panel>}
          {items.length > 0 && <Panel title="What it means for the company"><ul className="space-y-4">{items.map((b, i) => <li key={i}>{b.impact && <p className="font-medium">{b.impact}</p>}{b.text && <p className="text-ink-2">{b.text}</p>}</li>)}</ul></Panel>}
          <Panel title="Who and from where">
            <ul className="space-y-3">{s.actors.map((x) => <li key={x} className="flex items-center gap-3"><ActorMark actor={x} /><Value k="actor" v={x} className="min-w-0 truncate font-medium">{short(x)}</Value></li>)}</ul>
            {s.ips.length > 0 && <ul className="mt-4 space-y-1 border-t pt-4">{s.ips.map((ip) => <li key={ip} className="flex items-center justify-between gap-2"><Value k="ip" v={ip} mono /><Copy text={ip} label={`Copy ${ip}`} className="!size-8" /></li>)}</ul>}
            {s.origins.length > 0 && <p className="mt-4 border-t pt-4 text-ink-2">Began with: {s.origins.map(short).join(", ")}</p>}
          </Panel>
        </div>
      </div>
    </div>
  );
}
