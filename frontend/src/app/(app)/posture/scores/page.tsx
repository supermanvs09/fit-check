"use client";
import { Download } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { int } from "@/lib/format";
import { useCan, useFilters, useGet, useNames, useParam } from "@/lib/hooks";
import type { Posture, Subject, TypeScore } from "@/lib/types";
import { PlatformTile } from "@/components/brand";
import { BAND, BANDS, Owner, Score, Thing, TypeTag } from "@/components/labels";
import { FilterBar, ListTable, Look, useList, type Sort } from "@/components/lists";
import { Change, StatRow } from "@/components/stats";
import { Button, LinkButton, Load, Page, Panel, Segmented, Table } from "@/components/ui";

const Spread = ({ bands, label }: { bands: Partial<Record<(typeof BANDS)[number], number>>; label: string }) => { const all = BANDS.reduce((a, b) => a + (bands[b] ?? 0), 0); return <span role="img" aria-label={`${label}: ${BANDS.map((b) => `${bands[b] ?? 0} ${BAND[b][0].toLowerCase()}`).join(", ")}`} title={BANDS.map((b) => `${bands[b] ?? 0} ${BAND[b][0].toLowerCase()}`).join(", ")} className="flex h-2 w-40 gap-0.5 overflow-hidden rounded-full bg-[var(--track)]">{all > 0 && BANDS.filter((b) => bands[b]).map((b) => <span key={b} style={{ width: `${((bands[b] ?? 0) / all) * 100}%`, background: `var(--band-${b})` }} />)}</span>; };
export default function Scores() {
  const [by, setBy] = useParam("by", "one"), q = useGet<Posture>("/posture/overview", { window: "30d" }), can = useCan(), b = q.data?.bands, all = b ? BANDS.reduce((a, k) => a + (b[k] ?? 0), 0) : 0;
  const view = <Segmented label="Scores of" value={by} onChange={setBy} items={[{ key: "one", label: "Identities" }, { key: "group", label: "Connections and types" }]} />;
  return (
    <Page wide title="Scores" about="Each identity and credential starts at 100 and loses points for every control it does not meet." actions={<>{view}{can("export") && <LinkButton href="/reports?new=identities"><Download />Report</LinkButton>}</>}>
      <StatRow label="How many are in each band" items={BANDS.map((k) => ({ key: k, label: <span className="inline-flex items-center gap-2"><span aria-hidden className="size-2.5 rounded-[3px]" style={{ background: `var(--band-${k})` }} />{BAND[k][0]}</span>, value: b ? b[k] ?? 0 : "–", note: `${BAND[k][1]}${all ? `, ${Math.round(((b![k] ?? 0) / all) * 100)}% of all` : ""}`, href: `/posture/scores?band=${k}` }))} />
      {by === "one" ? <Every /> : <Load q={q}>{(d) => <div className="grid grid-cols-1 gap-4 xl:grid-cols-2"><Places items={d.connections} more={d.more_connections ?? 0} /><Types items={d.native_types} /></div>}</Load>}
    </Page>
  );
}
const FEW = 7;
/** A table that starts short. The rest opens in its place, a part at a time, however much there is. */
function Short<T>({ title, about, label, head, items, row, after }: { title: string; about?: string; label: string; head: React.ComponentProps<typeof Table>["head"]; items: T[]; row: (x: T) => React.ReactNode; after?: React.ReactNode }) {
  const [n, setN] = useState(FEW), left = items.length - n;
  return (
    <Panel title={title} about={about} className="flex flex-col" body="p-0 flex flex-1 flex-col">
      <Table label={label} head={head} className="border-t">{items.slice(0, n).map(row)}</Table>
      {(left > 0 || n > FEW || after) && <div className="mt-auto flex items-center justify-between gap-3 border-t px-3 py-2"><span className="flex">{left > 0 && <Button size="sm" look="quiet" onClick={() => setN(n + 25)}>Show {Math.min(25, left)} more</Button>}{n > FEW && <Button size="sm" look="quiet" onClick={() => setN(FEW)}>Show fewer</Button>}</span>{after}</div>}
    </Panel>
  );
}
const Places = ({ items, more }: { items: Posture["connections"]; more: number }) => (
  <Short title="By connection" about="Lowest score first" label="Score of each connection" items={items} head={["Connection", "Score", { label: "Healthy to critical", cut: 1 }, "To fix"]} after={more > 0 && <LinkButton size="sm" look="quiet" href="/integrations">All {int(items.length + more)} connections</LinkButton>}
    row={(c) => <tr key={c.connection_id}><td><span className="flex items-center gap-3"><PlatformTile name={c.platform} tip /><Link href={`/integrations/${c.connection_id}`} title={c.name} className="block max-w-[15rem] truncate font-medium hover:underline">{c.name}</Link></span></td><td><Score value={c.score} /></td><td><Spread bands={c.bands} label={c.name} /></td><td className="num text-ink-2">{int(c.failed_checks)}</td></tr>} />
);
function Types({ items }: { items: TypeScore[] }) {
  const n = useNames();
  return <Short title="By type" about="Lowest score first" label="Score of each type" items={items} head={["Type", "Score", { label: "Healthy to critical", cut: 1 }, "To fix"]}
    row={(t) => { const type = t.type.split("/").pop(); return <tr key={t.platform + t.type}><td><span className="flex items-center gap-3"><PlatformTile name={t.platform} type={type} /><span className="min-w-0"><span className="block max-w-[15rem] truncate font-medium">{n.type(type)}</span><span className="block text-sm text-ink-2">{n.short(t.platform)}, {int(t.subjects)}</span></span></span></td><td><Score value={t.score} /></td><td><Spread bands={t.bands} label={t.name} /></td><td className="num text-ink-2">{t.failed_checks ? int(t.failed_checks) : "–"}</td></tr>; }} />;
}
const SORTS: Sort[] = [["", "Lowest score", { sort_by: "score", sort_order: "asc" }], ["high", "Highest score", { sort_by: "score", sort_order: "desc" }], ["fell", "Fell most", { sort_by: "change", sort_order: "asc" }], ["fails", "Most to fix", { sort_by: "checks_failed", sort_order: "desc" }], ["name", "Name", { sort_by: "display_name", sort_order: "asc" }]];
function Every() {
  const n = useNames(), f = useFilters().data, list = useList<Subject>("/posture/subjects", { sorts: SORTS, fields: [{ many: true, key: "band", label: "Score", options: BANDS.map((b) => [b, `${BAND[b][0]}, ${BAND[b][1].toLowerCase()}`]) }, { many: true, key: "kind", param: "subject_type", label: "Kind", options: Object.entries(n.meta?.subject_types ?? {}).filter(([k]) => !["resource", "access_role"].includes(k)).map(([k, v]) => [k, v[1]]) }, { many: true, key: "team", param: "owner_team", label: "Owner", options: (f?.owner_teams ?? []).map((t) => [t.type, t.type]) }, { many: true, key: "weak", param: "pillar", label: "Loses points in", options: (n.meta?.pillars ?? []).map((p) => [p.code, p.name]) }] });
  return <><FilterBar list={list} placeholder="Name or id" /><ListTable<Subject> list={list} id={(s) => s.id} label="Every score" head={["Identity or credential", "Type", "Score", "30 days", "To fix", "Weakest in", "Owner"]} look={(s) => <Look id={s.id} name={s.display_name} />} empty={{ title: "Nothing scored yet", text: "Scores appear after the first read." }}
    row={(s) => <><td><Thing id={s.id} name={s.display_name} platform={s.platform} type={s.type} line={s.connection_name} /></td><td><TypeTag type={s.type} platform={s.platform} /></td><td><Score value={s.score} /></td><td><Change by={s.change} about="In 30 days" /></td><td className="num text-ink-2">{s.checks_failed ? `${s.checks_failed} of ${s.checks_evaluated}` : "–"}</td><td className="text-ink-2">{s.checks_failed && s.weakest_pillar ? n.pillar(s.weakest_pillar) : "–"}</td><td><Owner team={s.owner_team} /></td></>} /></>;
}
