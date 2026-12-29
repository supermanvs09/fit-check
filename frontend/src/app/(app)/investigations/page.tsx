"use client";
import { BinocularsIcon, CheckCircleIcon, FingerprintIcon, ShieldCheckIcon } from "@phosphor-icons/react";
import { Binoculars, Plus } from "lucide-react";
import Link from "next/link";
import { ago, dayMonth, plural } from "@/lib/format";
import { useCan, useGet, useParam } from "@/lib/hooks";
import type { Case, Odd, PageOf } from "@/lib/types";
import { PlatformStack, PlatformTile } from "@/components/brand";
import { CaseDialog } from "@/components/case-form";
import { Severity, Status, VERDICT, Who } from "@/components/labels";
import { FilterBar, ListTable, useList } from "@/components/lists";
import { OddRows } from "@/components/odd";
import { StatRow } from "@/components/stats";
import { Button, LinkButton, Page, Panel, Tile } from "@/components/ui";

/** Who behaves oddly and is not looked into yet: where the next investigation could start. */
function Worth({ known }: { known: Case[] }) {
  const q = useGet<PageOf<Odd>>("/anomalies/identities", { status: "new,suspicious", page_size: 50 }), busy = new Set(known.filter((c) => c.status !== "closed").flatMap((c) => c.subjects.map((s) => s.id))), rows = (q.data?.data ?? []).filter((r) => !busy.has(r.principal_id));
  return rows.length > 0 && <Panel className="mt-4" title="Not looked into yet" about="Identities that behave unlike before and are in no open investigation" body="p-0" actions={<LinkButton size="sm" look="quiet" href="/genome?show=unusual">See all</LinkButton>}><OddRows rows={rows.slice(0, 5)} action={(id) => <LinkButton size="sm" href={`/investigations?new=${id}`}>Investigate</LinkButton>} /></Panel>;
}
export default function Investigations() {
  const can = useCan()("write"), [start, setStart] = useParam("new"), list = useList<Case, { total: number; open: number; contained: number; closed: number; identities: number }>("/investigations", { tally: (c) => ({ status: { open: c.open, contained: c.contained, closed: c.closed } }), fields: [{ many: true, key: "status", label: "Status", options: [["open", "Open"], ["contained", "Contained"], ["closed", "Closed"]] }] }), c = list.counts;
  return (
    <Page wide title="Threat investigation" about="One place for a suspicion: who is involved, what happened when, what they could reach and what you found." actions={can && <Button look="primary" onClick={() => setStart("1")}><Plus />Open an investigation</Button>}>
      <StatRow label="Investigations in numbers" items={[{ key: "o", label: "Open", value: c?.open ?? "–", icon: BinocularsIcon, note: "Somebody is looking", href: "/investigations?status=open" }, { key: "k", label: "Contained", value: c?.contained ?? "–", icon: ShieldCheckIcon, note: "Stopped, not finished", href: "/investigations?status=contained" }, { key: "i", label: "Identities involved", value: c?.identities ?? "–", icon: FingerprintIcon, note: "In those that are not closed" }, { key: "c", label: "Closed", value: c?.closed ?? "–", icon: CheckCircleIcon, note: "With a verdict", href: "/investigations?status=closed" }]} />
      <FilterBar list={list} placeholder="Words or identity" />
      <ListTable<Case> list={list} id={(r) => r.id} label="Investigations" head={["Investigation", "Severity", "Status", "Identities", { label: "Period", cut: 1 }, { label: "Lead", cut: 3 }, { label: "Last change", cut: 2 }]} empty={{ title: "No investigations", text: "Open one when an alert or a behaviour needs more than a quick look.", icon: Binoculars, action: can && <Button onClick={() => setStart("1")}>Open an investigation</Button> }}
        row={(r) => (
          <>
            <td><div className="flex items-center gap-3">{r.subjects[0] ? <PlatformTile name={r.subjects[0].platform} type={r.subjects[0].type} tip /> : <Tile icon={BinocularsIcon} hue={262} />}<div className="min-w-0"><Link href={`/investigations/${r.id}`} className="block max-w-[20rem] truncate font-medium hover:underline">{r.title}</Link><p className="text-sm text-ink-2">Number {r.number}{r.verdict && `, ${VERDICT[r.verdict]?.toLowerCase()}`}{r.notes > 0 && `, ${plural(r.notes, "note")}`}</p></div></div></td><td><Severity value={r.severity} /></td><td><Status value={r.status} /></td>
            <td><span className="flex items-center gap-2">{r.subjects.length > 1 && <PlatformStack names={[...new Set(r.subjects.map((s) => s.platform))]} />}<span className="max-w-44 truncate">{r.subjects.length === 1 ? r.subjects[0].name : `${r.subjects.length} identities`}</span></span></td><td className="whitespace-nowrap text-ink-2">{dayMonth(r.window_from)} to {dayMonth(r.window_to)}</td><td><Who value={r.lead} /></td><td className="whitespace-nowrap text-ink-2">{ago(r.updated_at)}</td>
          </>)} />
      {can && !list.filtered && <Worth known={list.q.data?.data ?? []} />}
      {start && can && <CaseDialog start={start} onClose={() => setStart("")} />}
    </Page>
  );
}
