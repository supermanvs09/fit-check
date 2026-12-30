"use client";
import { AnchorIcon, ArrowsClockwiseIcon, ArrowsLeftRightIcon, BinocularsIcon, BroadcastIcon, CrownIcon, DesktopTowerIcon, DoorOpenIcon, ExportIcon, EyeSlashIcon, FireIcon, GlobeSimpleIcon, HammerIcon, KeyIcon, ListMagnifyingGlassIcon, QuestionIcon, TargetIcon, TerminalWindowIcon, TimerIcon, TrayArrowDownIcon, UserFocusIcon, UserIcon, CrosshairIcon, type Icon } from "@phosphor-icons/react";
import { ExternalLink } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/cn";
import { ago, country, date, plural, time } from "@/lib/format";
import { useGet, useNames } from "@/lib/hooks";
import type { Fired, Incident, IncidentFull, PageOf, Priority as Prio } from "@/lib/types";
import { PlatformMark } from "./brand";
import { Command } from "./command";
import { Severity, Who } from "./labels";
import { LinkButton, Rows, Tip, type Row } from "./ui";

/** The stages of an attack in the order of MITRE ATT&CK, each with its sign and what it means in plain words. */
export const STAGE: Record<string, [name: string, icon: Icon, about: string]> = {
  reconnaissance: ["Reconnaissance", BinocularsIcon, "Looking at the company from outside"], resource_development: ["Preparation", HammerIcon, "Getting accounts and machines for the attack"], initial_access: ["Initial access", DoorOpenIcon, "Getting in"], execution: ["Execution", TerminalWindowIcon, "Running something of their own"],
  persistence: ["Persistence", AnchorIcon, "Making sure to be able to come back"], privilege_escalation: ["Privilege escalation", CrownIcon, "Getting more rights"], defense_evasion: ["Defence evasion", EyeSlashIcon, "Not being seen"], credential_access: ["Credential access", KeyIcon, "Getting passwords, tokens and keys"], discovery: ["Discovery", ListMagnifyingGlassIcon, "Finding out what is there"],
  lateral_movement: ["Lateral movement", ArrowsLeftRightIcon, "Going from one machine to the next"], collection: ["Collection", TrayArrowDownIcon, "Reading what they came for"], command_and_control: ["Command and control", BroadcastIcon, "Steering it from outside"], exfiltration: ["Exfiltration", ExportIcon, "Taking it away"], impact: ["Impact", FireIcon, "Destroying or locking it"], "": ["Other", QuestionIcon, "Not linked to a stage"],
};
export const STAGES = Object.keys(STAGE);
const GRAVE: Record<Prio, string> = { P1: "bg-bad-ink text-white dark:bg-bad dark:text-black", P2: "bg-bad-soft text-bad-ink", P3: "bg-wait-soft text-wait-ink", P4: "bg-sunken text-ink-2" }, SAYS: Record<Prio, string> = { P1: "Act now", P2: "Act today", P3: "This week", P4: "When there is time" };
/** How soon somebody has to act. */
export const Priority = ({ value, className }: { value: Prio; className?: string }) => <Tip text={SAYS[value] ?? "Not known"}><span className={cn("num inline-grid h-6 min-w-8 shrink-0 place-items-center rounded-[6px] px-1.5 text-sm font-semibold", GRAVE[value] ?? GRAVE.P4, className)}>{value}</span></Tip>;
export const PRIORITIES: [string, string][] = [["P1", "P1, act now"], ["P2", "P2, act today"], ["P3", "P3, this week"], ["P4", "P4, when there is time"]];

/** The stages an attack went through, small enough for a row in a list. The words say how far it got. */
export function Reached({ stages, className, words = true }: { stages: string[]; className?: string; words?: boolean }) {
  if (!stages.length) return <span className="text-ink-3">Not known</span>;
  const last = STAGE[stages[stages.length - 1]] ?? STAGE[""];
  return (
    <span className={cn("inline-flex max-w-full items-center gap-2.5", className)}>
      <span className="flex items-center" role="img" aria-label={`Went through ${stages.map((s) => (STAGE[s] ?? STAGE[""])[0]).join(", ")}`}>
        {stages.map((s, i) => { const [name, Sign, about] = STAGE[s] ?? STAGE[""]; return <span key={s} className="flex items-center">{i > 0 && <span aria-hidden className="h-px w-1.5 bg-line-strong" />}<Tip text={<><b className="font-semibold">{name}</b><br />{about}</>}><span className={cn("grid size-6 place-items-center rounded-full border bg-surface", i === stages.length - 1 && "border-ink-2 bg-ink text-surface")}><Sign aria-hidden weight={i === stages.length - 1 ? "fill" : "regular"} className="size-3.5" /></span></Tip></span>; })}
      </span>
      {words && <span className="truncate text-sm text-ink-2 max-2xl:hidden">to {last[0].toLowerCase()}</span>}
    </span>
  );
}
export function lasted(from?: string | null, to?: string | null): string {
  if (!from || !to) return "–";
  const m = Math.max(0, Math.round((+new Date(to) - +new Date(from)) / 60_000));
  return m < 1 ? "under a minute" : m < 60 ? `${m} min` : m < 2880 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}` : plural(Math.round(m / 1440), "day");
}
/** 29 Dec 2026, 15:14 */
export const moment = (v?: string | null) => (v ? `${date(v)}, ${time(v)}` : "No time");
/** Out of ATT&CK's own numbers, the page that explains one. */
const attack = (id: string) => `https://attack.mitre.org/techniques/${id.replace(".", "/")}/`;
export const Technique = ({ a, bare }: { a: Pick<Fired, "mitre_id" | "technique">; bare?: boolean }) => a.mitre_id ? <span className="inline-flex min-w-0 flex-wrap items-center gap-x-2">{!bare && a.technique && <span>{a.technique}</span>}<a href={attack(a.mitre_id)} target="_blank" rel="noreferrer" className="num inline-flex items-center gap-1 text-brand-ink hover:underline">{a.mitre_id}<ExternalLink aria-hidden className="size-3" /></a></span> : <>{a.technique ?? <span className="text-ink-3">–</span>}</>;

/** One thing that fired: what it was, who and where, and the proof. */
export function Detail({ a, accounts, plain, names }: { a: Fired; accounts?: IncidentFull["accounts"]; plain?: boolean; names: (k: string) => string }) {
  const e = a.entities ?? {}, who = accounts?.find((x) => x.name === a.actor), [stage, Sign, about] = STAGE[a.stage] ?? STAGE[""];
  const rows: Row[] = [
    ["When", <span key="w" className="num">{date(a.first_at)}, {time(a.first_at)}{a.last_at && time(a.last_at) !== time(a.first_at) && ` to ${time(a.last_at)}`}{a.times > 1 && <span className="text-ink-2">, {plural(a.times, "time")}</span>}</span>, TimerIcon],
    ["Account", a.actor && (who?.record ? <Link key="a" href={`/records/${who.record.id}`} className="break-all font-medium hover:underline">{a.actor}</Link> : <span key="a" className="break-all">{a.actor}</span>), UserIcon],
    ...(e.user ? [["Done to", <span key="u" className="break-all">{e.user}</span>, UserFocusIcon] as Row] : []),
    ...(e.from || e.to ? [["Machine", <span key="m" className="inline-flex flex-wrap items-center gap-1.5">{e.from && <span className="break-all">{e.from}</span>}{e.from && e.to && e.from !== e.to && <span aria-label="to" className="text-ink-3">→</span>}{e.to && e.to !== e.from && <span className="break-all">{e.to}</span>}</span>, DesktopTowerIcon] as Row] : []),
    ...(e.target ? [["Target", <span key="t" className="break-words">{e.target}</span>, TargetIcon] as Row] : []),
    ...(e.ip ? [["Address", <span key="i" className="num">{e.ip}{e.country && <span className="text-ink-2">, {country(e.country)}</span>}</span>, GlobeSimpleIcon] as Row] : []),
    ...(plain ? [] : [["Technique", <Technique key="k" a={a} />, CrosshairIcon],
    ["Seen on", <span key="p" className="inline-flex items-center gap-2"><PlatformMark name={a.platform} />{names(a.platform)}</span>, ArrowsClockwiseIcon]] as Row[]),
  ];
  return (
    <div>
      {!plain && <p className="flex flex-wrap items-center gap-2.5 text-sm text-ink-2"><Tip text={about}><span className="inline-flex items-center gap-1.5"><Sign aria-hidden className="size-4" />{stage}</span></Tip><Severity value={a.severity} /></p>}
      {a.detail && <p className={cn("max-w-prose text-ink-2", plain ? "mt-1" : "mt-3")}>{a.detail}</p>}
      {a.command && <div className="mt-4"><p className="text-sm text-ink-2">What was run</p><Command label="command line">{a.command}</Command></div>}
      <Rows className={cn("grid-cols-[7.5rem_minmax(0,1fr)] gap-x-4", plain ? "mt-4 gap-y-2.5" : "mt-6 gap-y-4")} items={rows} />
    </div>
  );
}

export const Assigned = ({ to }: { to?: { to: string } | null }) => (to ? <Who value={to.to} /> : <span className="text-ink-3">Nobody yet</span>);

/** On the home page: an attack that is going on comes before everything else. */
export function Ongoing({ urgent }: { urgent: boolean }) {
  const n = useNames(), q = useGet<PageOf<Incident>>(urgent ? "/incidents" : null, { view: "open", page_size: 1 }), r = q.data?.data[0];
  if (r?.priority !== "P1") return null;
  const left = r.actions.all - r.actions.done, last = STAGE[r.stages.at(-1) ?? ""] ?? STAGE[""];
  return (
    <section aria-label="Attack going on" className="panel relative mb-4 flex flex-wrap items-center gap-x-5 gap-y-3 rounded-lg border bg-surface py-4 pl-5 pr-4 md:pl-6">
      <Priority value={r.priority} />
      <div className="min-w-0 flex-1 basis-64"><Link href={`/incidents/${r.id}`} className="block truncate font-semibold hover:underline">{r.title}</Link><p className="truncate text-sm text-ink-2">{r.platforms.map(n.short).join(", ")}, {r.accounts.length ? `${plural(r.accounts.length, "account")}, ` : ""}last activity {ago(r.last_at)}</p></div>
      <dl className="flex gap-x-7 text-sm max-lg:hidden"><div><dt className="text-ink-2">Got as far as</dt><dd>{last[0]}</dd></div><div><dt className="text-ink-2">Mitigations to do</dt><dd>{left} of {r.actions.all}</dd></div><div><dt className="text-ink-2">Assigned to</dt><dd><Assigned to={r.assigned} /></dd></div></dl>
      <LinkButton look="primary" href={`/incidents/${r.id}`}>Open the incident</LinkButton>
    </section>
  );
}
