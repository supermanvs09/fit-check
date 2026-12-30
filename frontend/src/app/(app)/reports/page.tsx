"use client";
import { ArrowsClockwiseIcon, ChartPieSliceIcon, CrownIcon, EyeSlashIcon, ScrollIcon, FileTextIcon, FingerprintIcon, KeyIcon, SealCheckIcon, WarningDiamondIcon } from "@phosphor-icons/react";
import { Download, FileText, Trash2 } from "lucide-react";
import { useState } from "react";
import { api } from "@/lib/api";
import { ago, int, plural } from "@/lib/format";
import { useAct, useCan, useGet, useNames, useParam, useScope } from "@/lib/hooks";
import type { Report, ReportKind } from "@/lib/types";
import { Who } from "@/components/labels";
import { Badge, Button, Confirm, Dialog, Empty, Field, IconButton, Input, Load, Page, Panel, Segmented, Table, Tile } from "@/components/ui";

const SIGN: Record<string, [icon: typeof KeyIcon, hue: number]> = { summary: [ChartPieSliceIcon, 262], findings: [WarningDiamondIcon, 25], compliance: [SealCheckIcon, 145], identities: [FingerprintIcon, 232], credentials: [KeyIcon, 62], access: [CrownIcon, 300], changes: [ArrowsClockwiseIcon, 185], exposure: [EyeSlashIcon, 335], audit: [ScrollIcon, 205] };
/** The sign of a report on its own colour, the same wherever the report turns up. */
const Sign = ({ kind, className }: { kind: string; className?: string }) => <Tile icon={SIGN[kind]?.[0] ?? FileTextIcon} hue={SIGN[kind]?.[1] ?? 232} className={className} />;
const FORMAT: Record<string, [string, string]> = { pdf: ["PDF", "To read and hand on"], xlsx: ["Excel", "To sort and calculate"], csv: ["CSV", "For other programs"] };
const size = (n: number) => (n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 ** 2).toFixed(1)} MB`);

const download = (r: Report) => api.save(`/reports/${r.id}/file`, `${r.title}.${r.format}`);

export default function Reports() {
  const q = useGet<{ data: Report[]; kinds: ReportKind[] }>("/reports"), [make, setMake] = useParam("new"), can = useCan(), n = useNames(), [drop, setDrop] = useState<Report | null>(null), get = useAct(download), del = useAct((r: Report) => api.del(`/reports/${r.id}`), { done: "Deleted", then: () => setDrop(null) });
  const kinds = (q.data?.kinds ?? []).filter((k) => (k.key !== "exposure" || can("exposure")) && (k.key !== "audit" || can("audit.all")));
  return (
    <Page wide title="Reports" about="A copy of how things stand now, to keep or hand on.">
      <Load q={q}>{(d) => (
        <>
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{kinds.map((k) => <li key={k.key} className="lift flex flex-col rounded-lg border bg-surface p-4"><Sign kind={k.key} className="size-10" /><h2 className="mt-3.5 font-medium">{k.name}</h2><p className="mt-0.5 flex-1 text-sm text-ink-2">{k.about}</p><div className="mt-4 flex items-center gap-1.5"><Button size="sm" aria-label={`Make: ${k.name}`} onClick={() => setMake(k.key)}>Make</Button><span className="ml-auto text-sm text-ink-3">{k.formats.map((f) => FORMAT[f][0]).join(", ")}</span></div></li>)}</ul>
          <Panel title="Made so far" className="mt-5" body={d.data.length ? "p-0" : undefined}>{!d.data.length ? <Empty title="No reports yet" icon={FileText}>Choose one above. It is ready in a moment.</Empty> : (
            <Table label="Reports" head={["Report", "Format", { label: "Lines", cut: 1 }, { label: "Made by", cut: 2 }, "When", { label: "", className: "w-36" }]}>{d.data.map((r) => { return <tr key={r.id}><td><span className="flex items-center gap-3"><Sign kind={r.kind} /><span className="min-w-0"><span className="block max-w-[26rem] truncate font-medium">{r.title}</span><span className="block text-sm text-ink-2">{r.platform === "all" ? "All platforms" : r.platform.split(",").map(n.short).join(", ")}</span></span></span></td><td><Badge>{FORMAT[r.format]?.[0] ?? r.format}</Badge> <span className="num ml-1 text-sm text-ink-3">{size(r.size)}</span></td><td className="num text-ink-2">{int(r.row_count)}</td><td><Who value={r.created_by} /></td><td className="whitespace-nowrap text-ink-2">{ago(r.created_at)}</td><td><span className="flex justify-end gap-1.5">{can("export") && <Button size="sm" busy={get.isPending && get.variables?.id === r.id} onClick={() => get.mutate(r)} aria-label={`Download ${r.title}`}><Download /><span className="max-[379px]:hidden">Download</span></Button>}{can("write") && <IconButton label={`Delete ${r.title}`} onClick={() => setDrop(r)}><Trash2 /></IconButton>}</span></td></tr>; })}</Table>)}</Panel>
          {make && can("export") && <Make kinds={kinds} start={make} onClose={() => setMake("")} />}
          <Confirm open={Boolean(drop)} onClose={() => setDrop(null)} onYes={() => drop && del.mutate(drop)} busy={del.isPending} danger hold title="Delete this report" yes="Delete">{drop?.title} is removed for everybody. You can make a new one at any time, with the numbers of that day.</Confirm>
        </>)}</Load>
    </Page>
  );
}
function Make({ kinds, start, onClose }: { kinds: ReportKind[]; start: string; onClose: () => void }) {
  const [kind, setKind] = useState(kinds.some((k) => k.key === start) ? start : ""), k = kinds.find((x) => x.key === kind), [format, setFormat] = useState("pdf"), [title, setTitle] = useState(""), f = k?.formats.includes(format) ? format : k?.formats[0] ?? "pdf", scope = useScope(), n = useNames();
  const save = useAct(async () => { const r = await api.post<Report>("/reports", { kind, format: f, title: title.trim() || k?.name }); await download(r); return r; }, { done: "The report is ready", then: onClose });
  return (
    <Dialog open onClose={onClose} title={k ? k.name : "Make a report"} about={k?.about ?? "Which one"} footer={k && <><Button onClick={onClose}>Cancel</Button><Button look="primary" busy={save.isPending} onClick={() => save.mutate()}><Download />Make and download</Button></>}>
      {!k ? <ul className="-mx-2 space-y-0.5">{kinds.map((x) => { return <li key={x.key}><button type="button" onClick={() => setKind(x.key)} className="item flex w-full items-center gap-3 rounded-md px-2 py-2 text-left hover:bg-sunken"><Sign kind={x.key} /><span><span className="block font-medium">{x.name}</span><span className="block text-sm text-ink-2">{x.about}</span></span></button></li>; })}</ul> : (
        <div className="space-y-5">
          <Field label="Name"><Input maxLength={200} value={title} placeholder={k.name} onChange={(e) => setTitle(e.target.value)} /></Field>
          <div><p className="mb-1.5 font-medium">Format</p><Segmented label="Format" value={f} onChange={setFormat} items={k.formats.map((x) => ({ key: x, label: FORMAT[x][0] }))} /><p className="mt-2 text-sm text-ink-2">{FORMAT[f][1]}.</p></div>
          <p className="text-ink-2">Covers {scope.all ? "all platforms" : scope.platforms.length ? scope.platforms.map(n.short).join(", ") : plural(scope.connections.length, "connection")}. Change that with the choice at the top of the page.</p>
        </div>
      )}
    </Dialog>
  );
}
