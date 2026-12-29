"use client";
import { CalendarBlankIcon, FingerprintIcon, GlobeSimpleIcon, IdentificationBadgeIcon, SpinnerIcon, UserIcon } from "@phosphor-icons/react";
import { Info, ScrollText } from "lucide-react";
import { useState } from "react";
import { ago, dateTime, human, plural } from "@/lib/format";
import { useCan, useGet } from "@/lib/hooks";
import type { Entry, Person } from "@/lib/types";
import { did, Sign } from "@/components/did";
import { Status, usePerson, Who } from "@/components/labels";
import { FilterBar, ListTable, useList } from "@/components/lists";
import { Badge, Dialog, Note, Page, Rows, type Row } from "@/components/ui";

const AREA: [string, string][] = [["auth", "Signing in"], ["account", "Own account"], ["user", "People and roles"], ["connection", "Connections"], ["plan", "Fixes"], ["finding", "Findings"], ["alert", "Alerts"], ["anomaly", "Behaviour"], ["leak", "Exposed secrets"], ["incident", "Incidents"], ["triggered", "Triggered rules"], ["investigation", "Investigations"], ["check", "Guardrails"], ["trusted", "Trusted accounts"], ["workspace", "Workspace"], ["report", "Reports"], ["record", "Owners"], ["example", "Example company"]];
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
    <Page wide title="Audit log" about="Who did what in this product. Entries cannot be changed or deleted here.">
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
