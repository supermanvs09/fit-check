"use client";
import { About } from "@/components/leaks";
import { CalendarBlankIcon, ClockCounterClockwiseIcon, FolderSimpleIcon, GitBranchIcon, WarningDiamondIcon } from "@phosphor-icons/react";
import { Check, FolderGit2, History, LoaderCircle, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";
import { ago, dateTime, int, plural } from "@/lib/format";
import { HOST, useAct, useCan } from "@/lib/hooks";
import type { Repo, RepoCounts } from "@/lib/types";
import { PlatformTile } from "@/components/brand";
import { Closed } from "@/components/leak";
import { FilterBar, ListTable, useList } from "@/components/lists";
import { StatRow } from "@/components/stats";
import { Badge, Button, Dialog, LinkButton, Page, Rows } from "@/components/ui";

/** What became of a search through the whole history. */
const Past = ({ status, at }: { status: string | null; at: string | null }) => status === "done" ? <span className="flex items-center gap-2"><Check aria-hidden className="size-4 text-good-ink" />Searched {ago(at)}</span> : status === "failed" ? <span className="flex items-center gap-2 text-bad-ink"><X aria-hidden className="size-4" />Failed {ago(at)}</span> : status === "running" || status === "queued" ? <span className="flex items-center gap-2 text-ink-2"><LoaderCircle aria-hidden className="size-4 animate-spin motion-reduce:animate-none" />{status === "queued" ? "Waits its turn" : "Searching now"}</span> : <span className="text-ink-3">Never searched</span>;
const Open = ({ r }: { r: Repo }) => (r.open ? <Link href={`/exposure?repository=${encodeURIComponent(r.path)}`} className="hover:underline">{r.open}{r.live > 0 && <span className="text-bad-ink">, {r.live} {r.live === 1 ? "works" : "work"}</span>}</Link> : <span className="text-ink-3">None</span>);

export default function Repositories() {
  const can = useCan()("exposure"), [open, setOpen] = useState<Repo | null>(null);
  const list = useList<Repo, RepoCounts>(can ? "/repositories" : null, { fields: [{ many: true, key: "host", param: "code_host", label: "Code on", options: Object.entries(HOST) }, { key: "history", label: "History", options: [["done", "Searched"], ["none", "Never searched"], ["running", "Searching now"], ["failed", "Failed"]] }] }), c = list.counts, scan = useAct((r: Repo) => api.post(`/repositories/${r.id}/history`, {}), { done: "Asked for. The scanner takes it with its next run." });
  if (!can) return <Closed />;
  return (
    <Page wide title="Repositories" about={<About>What your scanner reads, when it last did, and whose whole history it searched.</About>}>
      <StatRow label="Repositories in numbers" items={[{ key: "t", label: "Repositories", value: c?.total ?? "–", icon: FolderSimpleIcon, note: "The scanner knows these" }, { key: "s", label: "History searched", value: c?.searched ?? "–", icon: ClockCounterClockwiseIcon, note: c ? `Of ${c.total}` : "", href: "/exposure/repositories?history=done" }, { key: "n", label: "Never read", value: c?.never ?? "–", icon: WarningDiamondIcon, note: "Nothing is known about their code" }, { key: "l", label: "Read last", value: c?.last ? ago(c.last) : "–", icon: CalendarBlankIcon, note: c?.last ? dateTime(c.last) : "" }]} />
      <FilterBar list={list} placeholder="Name of a repository" />
      <ListTable<Repo> list={list} id={(r) => r.id} label="Repositories" head={["Repository", "Secrets to decide", { label: "Found in all", cut: 1 }, { label: "Branches", cut: 2 }, "Read last", "Its history"]} empty={{ title: "No repositories yet", text: "They appear when the scanner reports for the first time.", icon: FolderGit2 }}
        row={(r) => <><td><div className="flex items-center gap-3"><PlatformTile name={r.code_host} tip /><div className="min-w-0"><button type="button" onClick={() => setOpen(r)} className="block max-w-72 truncate text-left font-medium hover:underline">{r.path}</button><p className="text-sm text-ink-2">{HOST[r.code_host]}{r.is_private === false && <span className="text-bad-ink">, public</span>}</p></div></div></td><td className="whitespace-nowrap"><Open r={r} /></td><td className="num text-ink-2">{r.total || "–"}</td><td className="num text-ink-2">{r.branches.length || "–"}</td><td className="whitespace-nowrap text-ink-2">{r.waiting ? "New code waits" : r.last_scanned_at ? ago(r.last_scanned_at) : "Never"}</td><td className="whitespace-nowrap"><Past status={r.history_status} at={r.history_at} /></td></>} />
      {open && (
        <Dialog open side onClose={() => setOpen(null)} face={<PlatformTile name={open.code_host} className="size-12" />} title={open.path} about={HOST[open.code_host]}
          footer={<>{open.source === "own" && !["queued", "running"].includes(open.history_status ?? "") && <Button busy={scan.isPending} onClick={() => scan.mutate(open, { onSuccess: () => setOpen(null) })}><History />{open.history_status === "done" ? "Search the history again" : "Search the history"}</Button>}<LinkButton look="primary" href={`/exposure?repository=${encodeURIComponent(open.path)}`}>Its secrets</LinkButton></>}>
          <Rows className="gap-y-5 sm:grid-cols-[11rem_1fr]" items={[["To decide", <Open key="o" r={open} />, WarningDiamondIcon], ["Found in all", int(open.total), FolderSimpleIcon], ["Who can see it", open.is_private === null ? "Not known" : open.is_private ? "Private" : <Badge key="p" tone="bad">Everybody</Badge>, FolderSimpleIcon], ["Read last", open.last_scanned_at ? dateTime(open.last_scanned_at) : "Never", CalendarBlankIcon]]} />
          {open.branches.length > 0 && <section className="mt-8"><h3 className="text-md">Branches</h3><ul className="mt-3 overflow-hidden rounded-lg border">{open.branches.map((b) => <li key={b.name ?? ""} className="flex items-center gap-3 border-b px-4 py-2.5 last:border-b-0"><GitBranchIcon aria-hidden className="size-[18px] shrink-0 text-ink-2" /><span className="min-w-0 flex-1"><span className="block truncate font-medium">{b.name ?? "The default branch"}</span><span className="block truncate text-sm text-ink-2">{b.last_scanned_at ? `Read ${ago(b.last_scanned_at)}` : "Not read yet"}{b.last_commit && <>, up to <code className="text-xs">{b.last_commit.slice(0, 10)}</code></>}</span></span>{b.waiting && <Badge tone="wait">New code waits</Badge>}</li>)}</ul></section>}
          <section className="mt-8"><h3 className="text-md">Searches through the whole history</h3>
            {open.walks.length ? <ul className="mt-3 overflow-hidden rounded-lg border">{open.walks.map((w, i) => <li key={i} className="border-b px-4 py-3 last:border-b-0"><Past status={w.status} at={w.at ?? w.asked_at} /><p className="mt-0.5 text-sm text-ink-2">{[w.branch ?? "All branches", w.commits !== null && plural(w.commits, "commit"), w.findings !== null && (w.findings ? `${plural(w.findings, "secret")} found` : "nothing found")].filter(Boolean).join(", ")}</p></li>)}</ul> : <p className="mt-1.5 text-ink-2">None yet, so secrets that were taken out of the code are not known.</p>}
            {open.source === "scanner" && <p className="mt-3 text-sm text-ink-2">Such a search is started in the scanner itself.</p>}
          </section>
        </Dialog>)}
    </Page>
  );
}
