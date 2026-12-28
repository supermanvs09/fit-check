"use client";
import { BellIcon, BinocularsIcon, CalendarBlankIcon, EyeSlashIcon, FileTextIcon, FingerprintIcon, FlaskIcon, GitBranchIcon, GlobeSimpleIcon, HandshakeIcon, IdentificationBadgeIcon, KeyIcon, ListChecksIcon, PlugsConnectedIcon, PulseIcon, SignInIcon, SpinnerIcon, UserCircleGearIcon, UserIcon, UsersIcon, WarningDiamondIcon, WrenchIcon } from "@phosphor-icons/react";
import { Download, Info, ScrollText } from "lucide-react";
import { useState } from "react";
import { ago, dateTime, human, plural } from "@/lib/format";
import { useCan, useGet } from "@/lib/hooks";
import type { Entry, Person } from "@/lib/types";
import { Status, usePerson, Who } from "@/components/labels";
import { FilterBar, ListTable, useList } from "@/components/lists";
import { Badge, Dialog, LinkButton, Note, Page, Rows, Tile, type Row } from "@/components/ui";

const DID: Record<string, string> = { "auth.login": "Signed in", "auth.logout": "Signed out", "auth.refresh_reused": "An old sign-in was used again", "account.mfa_on": "Switched the second step on", "account.mfa_off": "Switched the second step off", "account.password_changed": "Changed their password", "account.session_ended": "Signed a browser out", "checks.run": "Assessed the posture", "check.switched_off": "Switched a control off", "check.switched_on": "Switched a control on", "connection.added": "Connected a platform", "connection.changed": "Changed a connection", "connection.checked": "Tested a connection", "connection.removed": "Removed a connection", "connection.sync_requested": "Asked for a read", "investigation.opened": "Opened an investigation", "investigation.changed": "Changed an investigation", "investigation.noted": "Wrote in an investigation", "investigation.identities_added": "Added identities to an investigation", "plan.created": "Wrote a fix", "plan.submitted": "Sent a fix for approval", "plan.approved": "Approved a fix", "plan.rejected": "Sent a fix back", "plan.applied": "Carried out a fix", "plan.step_done": "Did a step of a fix", "plan.step_reopened": "Took back a step of a fix", "plan.cancelled": "Cancelled a fix", "plan.assigned": "Assigned a fix", "plan.comment": "Commented on a fix", "record.owner_set": "Set an owner", "report.created": "Made a report", "report.deleted": "Deleted a report", "repository.history_scan": "Asked for a history search", "trusted.saved": "Saved a trusted account", "trusted.removed": "Removed a trusted account", "user.added": "Added a person", "user.changed": "Changed a person", "anomaly.expected": "Called a behaviour expected", "anomaly.suspicious": "Called a behaviour suspicious", "anomaly.new": "Reopened a behaviour", "example.made": "Made the example company", "example.removed": "Removed the example company" };
const AREA: [string, string][] = [["auth", "Signing in"], ["account", "Own account"], ["user", "People and roles"], ["connection", "Connections"], ["plan", "Fixes"], ["finding", "Findings"], ["alert", "Alerts"], ["anomaly", "Behaviour"], ["leak", "Exposed secrets"], ["investigation", "Investigations"], ["check", "Controls"], ["trusted", "Trusted accounts"], ["report", "Reports"], ["record", "Owners"], ["example", "Example company"]];
const SIGN: Record<string, [icon: typeof KeyIcon, hue: number]> = { auth: [SignInIcon, 232], account: [UserCircleGearIcon, 232], user: [UsersIcon, 300], connection: [PlugsConnectedIcon, 185], plan: [WrenchIcon, 262], finding: [WarningDiamondIcon, 62], alert: [BellIcon, 25], anomaly: [PulseIcon, 335], leak: [EyeSlashIcon, 25], investigation: [BinocularsIcon, 335], check: [ListChecksIcon, 145], checks: [ListChecksIcon, 145], trusted: [HandshakeIcon, 145], report: [FileTextIcon, 262], record: [IdentificationBadgeIcon, 62], repository: [GitBranchIcon, 300], example: [FlaskIcon, 185] };
const Sign = ({ action, className }: { action: string; className?: string }) => { const [icon, hue] = SIGN[action.split(".")[0]] ?? [KeyIcon, 232]; return <Tile icon={icon} hue={hue} className={className} />; };
const did = (a: string) => DID[a] ?? human(a.replace(".", ": "));
const show = (v: unknown): string => (v === null || v === undefined || v === "" ? "–" : typeof v === "boolean" ? (v ? "Yes" : "No") : Array.isArray(v) ? v.join(", ") : typeof v === "object" ? ("from" in v && "to" in v ? `${show((v as { from: unknown }).from)} to ${show((v as { to: unknown }).to)}` : Object.entries(v).map(([k, x]) => `${human(k)}: ${show(x)}`).join(", ")) : String(v));

type Line = Entry & { times?: Entry[] };
/** The same thing by the same person from the same place several times in a row is one line that says how often. */
const fold = (rows: Line[]) => rows.reduce<Line[]>((out, r) => {
  const last = out.at(-1), same = last && ["action", "actor_email", "target_id", "target_name", "outcome", "ip"].every((k) => last[k as keyof Entry] === r[k as keyof Entry]);
  if (same) last.times = [...(last.times ?? [last]), r]; else out.push({ ...r });
  return out;
}, []);

export default function Audit() {
  const people = useGet<Person[]>("/people").data ?? [], can = useCan(), all = can("audit.all"), person = usePerson(), [open, setOpen] = useState<Line | null>(null);
  const list = useList<Entry>("/audit", { fields: [{ many: true, key: "area", label: "About", options: AREA }, ...(all ? [{ many: true, key: "actor", label: "Person", options: people.map((p) => [p.email, p.full_name || p.email] as [string, string]) }] : []), { key: "outcome", label: "Result", options: [["success", "Worked"], ["failure", "Failed"]] }, { key: "days", label: "Within", options: [["1", "24 hours"], ["7", "7 days"], ["30", "30 days"], ["90", "90 days"]] }] });
  return (
    <Page wide title="Audit log" about="Who did what in this product. Entries cannot be changed or deleted here." actions={all && can("export") && <LinkButton href="/reports?new=audit"><Download />Report</LinkButton>}>
      {!all && <Note icon={Info}>You see what you did yourself. Administrators and operators see everybody.</Note>}
      <FilterBar list={list} placeholder="Action, person or name" />
      <ListTable<Line> list={list} fold={fold} id={(r) => String(r.id)} label="Audit log" head={["What", "Person", { label: "On", cut: 3 }, { label: "Result", cut: 2 }, { label: "Address", cut: 1 }, "When"]} empty={{ title: "Nothing yet", text: "Every sign-in and change is written here.", icon: ScrollText }}
        row={(r) => (
          <>
            <td><span className="flex items-center gap-3"><Sign action={r.action} className="size-8" /><button type="button" onClick={() => setOpen(r)} className="text-left font-medium hover:underline">{did(r.action)}</button>{r.times && <Badge>{r.times.length} times</Badge>}</span></td><td><Who value={r.actor_email} /></td><td className="text-ink-2"><span className="block max-w-72 truncate" title={r.target_name}>{r.target_name || "–"}</span></td>
            <td>{r.outcome === "success" ? <span className="text-ink-2">Worked</span> : <Status value="failed" label="Failed" />}</td><td className="num text-ink-2">{r.ip ?? "–"}</td><td className="whitespace-nowrap text-ink-2" title={dateTime(r.at)}>{ago(r.at)}</td>
          </>)} />
      {open && <Dialog open side onClose={() => setOpen(null)} face={<Sign action={open.action} className="size-12" />} title={did(open.action)}><Rows className="gap-y-5 sm:grid-cols-[11rem_1fr]" items={[["Person", <span key="p" className="flex flex-wrap items-center gap-x-2"><Who value={open.actor_email} />{person(open.actor_email).toLowerCase() !== open.actor_email.toLowerCase() && <span className="text-ink-2">{open.actor_email}</span>}</span>, UserIcon], ["Result", open.outcome === "success" ? <Status key="s" value="ready" label="Worked" /> : <Status key="s" value="failed" label="Failed" />, SpinnerIcon], ...(open.target_name ? [["On", open.target_name, IdentificationBadgeIcon] as Row] : []), ["When", open.times ? <ul key="t">{open.times.slice(0, 5).map((t) => <li key={t.id}>{dateTime(t.at)}</li>)}{open.times.length > 5 && <li className="text-ink-2">and {plural(open.times.length - 5, "time")} more, the first at {dateTime(open.times.at(-1)!.at)}</li>}</ul> : dateTime(open.at), CalendarBlankIcon], ["Address", open.ip, GlobeSimpleIcon], ["Entry", `${open.action}, ${open.times ? `numbers ${open.times.at(-1)!.id} to ${open.times[0].id}` : `number ${open.id}`}`, FingerprintIcon], ...Object.entries(open.details ?? {}).map(([k, v]) => [human(k), show(v)] as Row)]} /></Dialog>}
    </Page>
  );
}
