"use client";
import { FileMagnifyingGlassIcon, FingerprintIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { int } from "@/lib/format";
import { useDebounced } from "@/lib/hooks";
import { Severity } from "../labels";
import { Badge, Copy, Empty, Input, Loading, Panel, Problem, Segmented, Select, Table, type Tone } from "../ui";
import { Pages, usePages } from "./events";
import { ActorMark, short, size, useCase, useCaseGet, utc, utcFull, type Actor } from "./kit";

const N = ({ l, n }: { l: string; n?: number }) => <span className="inline-flex items-center gap-1.5">{l}{n !== undefined && <span className="num font-normal text-inherit">{int(n)}</span>}</span>;

/** Everybody and everything that made a call, with what was found about them. */
export function Identities() {
  const { filters: f, patch, go } = useCase(), [text, setText] = useState(f.q ?? ""), typed = useDebounced(text.trim(), 250), sent = useRef(f.q ?? ""), at = usePages(JSON.stringify([f.nature, f.kind, f.q]), 25);
  useEffect(() => { if (typed !== sent.current) { sent.current = typed; patch({ q: typed || undefined }); } }, [typed, patch]);
  const everybody = useCaseGet<{ identities: Actor[]; total: number; natures: Record<string, number> }>("/identities"), q = useCaseGet<{ identities: Actor[]; total: number }>("/identities", { nature: f.nature, kind: f.kind, q: f.q, limit: at.size, offset: at.offset }), rows = q.data?.identities, n = everybody.data?.natures, kinds = [...new Set((everybody.data?.identities ?? []).filter((i) => !f.nature || i.nature === f.nature).map((i) => i.kind))].filter(Boolean).sort();
  return (
    <Panel body="p-0" className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 border-b px-5 py-4">
        <Segmented label="Kind" value={f.nature ?? "all"} onChange={(v) => patch({ nature: v === "all" ? undefined : v, kind: undefined })} items={[{ key: "all", label: <N l="All" n={everybody.data?.total} /> }, { key: "non-human", label: <N l="Machines" n={n && (n["non-human"] ?? 0)} /> }, { key: "human", label: <N l="People" n={n && (n.human ?? 0)} /> }]} />
        {kinds.length > 1 && <Select aria-label="Type" className="w-44" value={f.kind ?? ""} onChange={(e) => patch({ kind: e.target.value || undefined })}><option value="">Every type</option>{kinds.map((k) => <option key={k}>{k}</option>)}</Select>}
        <div className="ml-auto w-full sm:w-64"><Input type="search" data-search aria-label="Search identities" placeholder="Search identities" value={text} onChange={(e) => setText(e.target.value)} /></div>
      </div>
      {q.error && !rows ? <Problem error={q.error} retry={() => q.refetch()} /> : !rows ? <Loading rows={8} /> : !rows.length ? <Empty icon={FingerprintIcon} title="No identity matches">Try another word or kind.</Empty> : (
        <div className={cn(q.isPlaceholderData && "opacity-60 transition-opacity")}>
          <Table label="Identities" className="rounded-none" head={["Identity", { label: "Findings", className: "text-right" }, "Highest", { label: "Events", className: "text-right" }, { label: "Failed", className: "text-right", cut: 3 }, { label: "Addresses", className: "text-right", cut: 4 }, { label: "Keys", className: "text-right", cut: 1 }, { label: "Started by", cut: 2 }, { label: "Last seen (UTC)", cut: 5 }]}>
            {rows.map((i) => <tr key={i.actor} onClick={() => go("events", { actor: i.actor })} className="cursor-pointer">
              <td><span className="flex items-center gap-3"><ActorMark actor={i.actor} person={i.nature === "human"} /><span className="min-w-0"><button type="button" title={`${i.actor}\nShow its events`} onClick={(e) => { e.stopPropagation(); go("events", { actor: i.actor }); }} className="block max-w-72 truncate text-left font-medium underline-offset-2 hover:underline">{short(i.actor)}</button><span className="block text-sm text-ink-2">{i.kind}{i.nature === "human" ? ", a person" : ""}</span></span></span></td>
              <td className="num text-right">{i.findings ? <button type="button" title="Show its findings" onClick={(e) => { e.stopPropagation(); go("findings", { q: i.actor }); }} className="font-medium underline-offset-2 hover:underline">{int(i.findings)}</button> : <span className="text-ink-3">0</span>}</td>
              <td>{i.max_severity ? <Severity value={i.max_severity} /> : <span className="text-ink-3">–</span>}</td><td className="num text-right">{int(i.events)}</td><td className={cn("num text-right", !i.errors && "text-ink-3")}>{int(i.errors)}</td><td className="num text-right">{int(i.ips)}</td><td className="num text-right">{int(i.keys)}</td>
              <td className="max-w-44 truncate text-ink-2" title={i.origin}>{!i.origin_known ? "Not known" : i.origin === i.actor ? "Itself" : short(i.origin)}</td><td className="num whitespace-nowrap text-ink-2">{utc(i.last)}</td>
            </tr>)}
          </Table>
          <Pages at={at} total={q.data!.total} />
        </div>
      )}
    </Panel>
  );
}

type FileRow = { id: number; rel_path: string; size: number | null; sha256: string | null; kind: string; status: string; note: string | null; records: number | null; new_events: number | null; rejected: number | null; account: string | null; region: string | null; oldest: string | null; newest: string | null; uploaded_at: string | null };
export type FilePage = { rows: FileRow[]; total: number; counts: Record<string, number>; kinds: Record<string, number>; sums: { records: number; new_events: number; rejected: number } };
const STATE: Record<string, [Tone, string]> = { uploaded: ["wait", "Not read yet"], receiving: ["neutral", "Arriving"], processing: ["brand", "Being read"], parsed: ["good", "Read"], stored: ["neutral", "Kept"], duplicate: ["neutral", "Twice"], skipped: ["neutral", "Skipped"], aborted: ["neutral", "Cancelled"], error: ["bad", "Not readable"] };
const KIND: Record<string, string> = {
  cloudtrail_trail: "Trail file", cloudtrail_json: "CloudTrail JSON", cloudtrail_lookup: "Answer of lookup-events", cloudtrail_csv: "Event history CSV", cloudtrail_digest: "Digest file", guardduty_findings: "GuardDuty findings", securityhub_findings: "Security Hub findings", inspector_findings: "Inspector findings", vpc_flow_log: "VPC flow log",
  waf_log: "WAF log", eks_audit: "EKS audit log", apigw_access_log: "API Gateway log", dns_resolver_log: "DNS resolver log", ocsf_security_lake: "Security Lake (OCSF)", iam_credential_report: "IAM credential report", unknown: "Not recognised",
};
/** What was added to the case, and what became of each file. */
export function Files() {
  const { filters: f, patch, go } = useCase(), at = usePages(f.status ?? "", 50), q = useCaseGet<FilePage>("/files", { status: f.status, limit: at.size, offset: at.offset }), d = q.data, order = Object.keys(STATE);
  return (
    <Panel body="p-0" className="overflow-hidden">
      {d && <div className="flex flex-wrap items-center gap-3 border-b px-5 py-4"><Segmented label="What became of them" value={f.status ?? "all"} onChange={(v) => patch({ status: v === "all" ? undefined : v })} items={[{ key: "all", label: <N l="All" n={Object.values(d.counts).reduce((a, b) => a + b, 0)} /> }, ...order.filter((s) => d.counts[s] || f.status === s).map((s) => ({ key: s, label: <N l={STATE[s][1]} n={d.counts[s] ?? 0} /> }))]} /></div>}
      {q.error && !d ? <Problem error={q.error} retry={() => q.refetch()} /> : !d ? <Loading rows={8} /> : !d.rows.length ? <Empty icon={FileMagnifyingGlassIcon} title="No files">{f.status ? "No file is in this state." : "Add logs to begin."}</Empty> : (
        <div className={cn(q.isPlaceholderData && "opacity-60 transition-opacity")}>
          <Table label="Files" className="rounded-none" head={["File", "State", { label: "Records", className: "text-right" }, { label: "New events", className: "text-right" }, { label: "Size", className: "text-right", cut: 3 }, { label: "Covers (UTC)", cut: 4 }, { label: "Region", cut: 2 }, { label: "SHA-256", cut: 1 }]}>
            {d.rows.map((r) => { const [tone, word] = STATE[r.status] ?? ["neutral", r.status], cut = r.rel_path.lastIndexOf("/") + 1, open = Boolean(r.new_events), name = r.rel_path.slice(cut); return (
              <tr key={r.id} onClick={open ? () => go("events", { file: String(r.id) }) : undefined} className={cn(open && "cursor-pointer")}>
                <td className="max-w-md"><span title={r.rel_path}>{open ? <button type="button" onClick={(e) => { e.stopPropagation(); go("events", { file: String(r.id) }); }} className="block max-w-full truncate text-left font-medium underline-offset-2 hover:underline">{name}</button> : <span className="block truncate font-medium">{name}</span>}<span className="block truncate text-sm text-ink-3">{[KIND[r.kind] ?? (r.kind === "pending" ? null : r.kind), cut > 0 && r.rel_path.slice(0, cut - 1)].filter(Boolean).join(" · ") || "–"}</span></span>{r.note && <span className={cn("mt-0.5 line-clamp-2 text-sm", r.status === "error" ? "text-bad-ink" : "text-ink-2")} title={r.note}>{r.note}</span>}</td>
                <td><Badge tone={tone}>{word}</Badge></td><td className="num text-right">{r.records ? int(r.records) : "–"}{r.rejected ? <span className="block text-sm text-wait-ink">{int(r.rejected)} unreadable</span> : null}</td><td className="num text-right">{r.new_events ? int(r.new_events) : "–"}</td><td className="num whitespace-nowrap text-right text-ink-2">{size(r.size)}</td>
                <td className="num whitespace-nowrap text-ink-2" title={r.oldest ? `${utcFull(r.oldest)} to ${utcFull(r.newest)}` : undefined}>{r.oldest ? <>{utc(r.oldest)}<span className="block text-sm text-ink-3">to {utc(r.newest)}</span></> : "–"}</td><td className="text-ink-2">{r.region ?? "–"}</td>
                <td onClick={(e) => e.stopPropagation()}>{r.sha256 ? <span className="flex items-center gap-1 font-mono text-[0.92em] text-ink-2" title={r.sha256}>{r.sha256.slice(0, 10)}<Copy text={r.sha256} label="Copy the SHA-256" className="!size-7" /></span> : "–"}</td>
              </tr>); })}
          </Table>
          <Pages at={at} total={d.total} sizes={[50, 100, 200]} />
        </div>
      )}
    </Panel>
  );
}
