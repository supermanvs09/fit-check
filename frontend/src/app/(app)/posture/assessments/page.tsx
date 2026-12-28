"use client";
import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { api } from "@/lib/api";
import { ago, dateTime, dayMonth, int, plural } from "@/lib/format";
import { useAct, useCan, useGet, useParam } from "@/lib/hooks";
import type { PageOf, Posture, Scan } from "@/lib/types";
import { Lines } from "@/components/charts";
import { Score, usePerson } from "@/components/labels";
import { Badge, Button, Empty, Load, Page, Pager, Panel, Segmented, Table } from "@/components/ui";

const WINDOWS = [["7d", "7 days"], ["30d", "30 days"], ["90d", "90 days"]];
export default function Assessments() {
  const [page, setPage] = useState(1), [window, setWindow] = useParam("window", "90d"), q = useGet<PageOf<Scan>>("/posture/scans", { page, page_size: 25 }), o = useGet<Posture>("/posture/overview", { window }), can = useCan(), person = usePerson();
  const scan = useAct(() => api.post<{ new_findings: number; resolved_findings: number }>("/posture/scan", {}), { done: (r) => `Assessed. ${int(r?.new_findings ?? 0)} new, ${int(r?.resolved_findings ?? 0)} fixed` });
  return (
    <Page wide back={{ href: "/posture", label: "Posture" }} title="Assessments" about={o.data?.computed_at ? `The last one was ${ago(o.data.computed_at)}. One runs by itself after every read of a platform.` : "One runs by itself after every read of a platform."} actions={<><Segmented label="Period" value={window} onChange={setWindow} items={WINDOWS.map(([key, label]) => ({ key, label }))} />{can("operate") && <Button look="primary" busy={scan.isPending} onClick={() => scan.mutate()}><RefreshCw />Assess now</Button>}</>}>
      <div className="mb-4 grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Panel title="Score after each assessment"><Load q={o}>{(d) => <Lines label="Score after each assessment" data={d.trend.map((t) => ({ date: t.at, score: t.score }))} series={[{ key: "score", label: "Score", color: "var(--series-1)" }]} min={60} max={100} height={200} when={dayMonth} band={[80, 100, "Healthy"]} />}</Load></Panel>
        <Panel title="Open findings after each assessment"><Load q={o}>{(d) => <Lines label="Open findings after each assessment" data={d.trend.map((t) => ({ date: t.at, open: t.open_findings }))} series={[{ key: "open", label: "Open findings", color: "var(--series-2)" }]} height={200} when={dayMonth} />}</Load></Panel>
      </div>
      <Panel body="p-0"><Load q={q}>{(d) => !d.data.length ? <Empty title="No assessments yet">The first one runs after the first read of a platform.</Empty> : (
        <>
          <Table label="Assessments" head={["When", "Score", { label: "Measured", cut: 1 }, "New", "Fixed", "Open after", { label: "Started by", cut: 2 }]}>{d.data.map((s) => (
            <tr key={s.scan_id}>
              <td><span className="flex flex-wrap items-center gap-2"><span className="whitespace-nowrap font-medium">{dateTime(s.started_at)}</span>{s.connections_failed > 0 && <Badge tone="wait" title="Their last known state was used">{plural(s.connections_failed, "connection")} not up to date</Badge>}{s.status === "failed" && <Badge tone="bad">Failed</Badge>}</span></td>
              <td><Score value={s.score} /></td><td className="num text-ink-2">{int(s.subjects_scanned)}</td><td className="num">{s.new_findings ? int(s.new_findings) : "–"}</td><td className="num">{s.resolved_findings ? int(s.resolved_findings) : "–"}</td><td className="num text-ink-2">{int(s.total_open)}</td><td className="text-ink-2">{s.requested_by === "schedule" ? "By itself" : person(s.requested_by)}</td>
            </tr>))}
          </Table>
          <Pager at={d.pagination} onChange={setPage} />
        </>)}</Load></Panel>
    </Page>
  );
}
