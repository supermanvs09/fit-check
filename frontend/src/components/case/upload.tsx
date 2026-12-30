"use client";
import { CheckCircleIcon, FolderOpenIcon, PlayIcon, UploadSimpleIcon, WarningCircleIcon, XCircleIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { cn } from "@/lib/cn";
import { int, plural } from "@/lib/format";
import { SAVED, tooMuch, upload, type Chosen, type Result, type Seen } from "@/lib/upload";
import { useQueryClient } from "@tanstack/react-query";
import { Command } from "../command";
import { used } from "../idle";
import { Button, Note, Panel } from "../ui";
import { Info } from "lucide-react";
import { Progress } from "./job";
import { Fact, size, useCase, useCaseGet } from "./kit";
import type { FilePage } from "./lists";

/* What is on its way, per case. It lives outside the page, so that it goes on while somebody looks at another tab. */
type Run = Seen & { stage: "upload" | "saved" | "error"; files: number; results?: Result[]; error?: string };
const runs = new Map<string, Run>(), watchers = new Set<() => void>(), watch = (f: () => void) => { watchers.add(f); return () => { watchers.delete(f); }; };
const put = (id: string, v: Run | null) => { if (v) runs.set(id, v); else runs.delete(id); watchers.forEach((f) => f()); };
export const uploading = (id: string) => runs.get(id)?.stage === "upload";
const stay = (e: BeforeUnloadEvent) => e.preventDefault();

/** Every file below a folder that was dropped. */
async function walk(entry: FileSystemEntry, prefix = ""): Promise<Chosen[]> {
  if (entry.isFile) return [await new Promise<Chosen>((ok, no) => (entry as FileSystemFileEntry).file((file) => ok({ file, path: `${prefix}${file.name}` }), no))];
  const reader = (entry as FileSystemDirectoryEntry).createReader(), all: FileSystemEntry[] = [];
  for (;;) { const some = await new Promise<FileSystemEntry[]>((ok, no) => reader.readEntries(ok, no)); if (!some.length) break; all.push(...some); }
  return (await Promise.all(all.map((e) => walk(e, `${prefix}${entry.name}/`)))).flat();
}

export function AddLogs() {
  const { id, go, run: analyse, job, can, service, waiting, starting, again } = useCase(), qc = useQueryClient(), now = useSyncExternalStore(watch, () => runs.get(id) ?? null, () => null), files = useCaseGet<FilePage>("/files", { limit: 1 }), [over, setOver] = useState(false), pick = useRef<HTMLInputElement>(null), folder = useRef<HTMLInputElement>(null), followed = useRef(false);
  const busy = now?.stage === "upload" || job?.state === "running", d = files.data;
  useEffect(() => () => { if (!uploading(id)) put(id, null); }, [id]);
  // Somebody who starts the analysis here wants to see the result.
  useEffect(() => { if (job?.state === "running") followed.current = true; else if (job?.state === "done" && followed.current) { followed.current = false; go("overview"); } }, [job?.state, go]);
  const send = async (list: Chosen[]) => {
    if (busy) return;
    if (!list.length) return void toast("There are no files in it. Choose log files, or a folder with log files.");
    const total = list.reduce((n, x) => n + x.file.size, 0), base = { files: list.length, sent: 0, total }, no = tooMuch(list);
    if (no) return put(id, { ...base, stage: "error", error: no });
    put(id, { ...base, stage: "upload" });
    // It can take longer than somebody may be away, and a sign-out would stop it.
    const alive = setInterval(used, 2000); window.addEventListener("beforeunload", stay);
    try {
      const results = await upload(id, list, (s) => put(id, { ...base, stage: "upload", ...s })), ok = results.filter((r) => SAVED.includes(r.status)).length, bad = results.filter((r) => r.status === "error").length;
      put(id, { ...base, sent: total, stage: "saved", results });
      (bad ? toast.error : toast.success)(bad ? `${plural(bad, "file")} could not be saved` : ok ? `${plural(ok, "file")} added` : "Nothing new: these files are in the case already");
    } catch (e) { put(id, { ...base, stage: "error", error: (e as Error).message }); toast.error((e as Error).message); } finally {
      clearInterval(alive); if (![...runs.values()].some((r) => r.stage === "upload")) window.removeEventListener("beforeunload", stay);
      void qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("/assessment") });
    }
  };
  const chosen = (e: React.ChangeEvent<HTMLInputElement>) => { const l = [...(e.target.files ?? [])].map((file) => ({ file, path: file.webkitRelativePath || file.name })); e.target.value = ""; void send(l); };
  const drop = async (e: React.DragEvent) => {
    e.preventDefault(); setOver(false);
    const entries = [...e.dataTransfer.items].map((i) => i.webkitGetAsEntry()).filter((x): x is FileSystemEntry => Boolean(x)), plain = [...e.dataTransfer.files].map((file) => ({ file, path: file.name }));
    try { await send(entries.length ? (await Promise.all(entries.map((x) => walk(x)))).flat() : plain); } catch { toast.error("These files could not be read. Try the button instead."); }
  };
  if (!can) return <div className="space-y-5"><Note icon={Info}>{job === null && !d?.total ? "Nothing was added to this case yet. " : ""}{service ? "Logs can be added by people with the role Analyst or Administrator." : <>New cases and new logs need your assessment service. Its address goes into <code className="font-mono text-[0.92em]">NHI_ASSESSMENT_SERVICE_URL</code> of the backend. What was analysed before can be read without it.</>}</Note><Sums d={d} /></div>;
  return (
    <div className="space-y-5">
      <Panel title="Add logs" about="CloudTrail files, event history, GuardDuty and Security Hub findings, flow logs and more. Nothing is read until you start it.">
        <input ref={pick} type="file" multiple hidden accept=".json,.gz,.zip,.tgz,.tar,.csv,.log,.txt" onChange={chosen} /><input ref={(el) => { folder.current = el; el?.setAttribute("webkitdirectory", ""); }} type="file" multiple hidden onChange={chosen} />
        <div onDragOver={(e) => { e.preventDefault(); if (!busy) setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop} className={cn("grid place-items-center rounded-lg border border-dashed px-6 py-10 text-center transition-colors", over ? "border-brand bg-brand-soft" : "border-line-strong bg-soft", busy && "opacity-60")}>
          <UploadSimpleIcon aria-hidden className="mb-3 size-8 text-ink-3" /><p className="text-md">Drop files or a folder here</p><p className="mb-5 text-ink-2">JSON, CSV, text, and packed as .gz, .zip or .tar. Up to 5 GB at once.</p>
          <div className="flex flex-wrap justify-center gap-2"><Button look="primary" disabled={busy} onClick={() => pick.current?.click()}>Choose files</Button><Button disabled={busy} onClick={() => folder.current?.click()}><FolderOpenIcon />Choose a folder</Button></div>
        </div>
        {now && <Way run={now} />}
      </Panel>
      {job?.state === "running" ? <Progress job={job} /> : waiting > 0 && now?.stage !== "upload" && <Panel><div className="flex flex-wrap items-center gap-4"><div className="min-w-0 flex-1 basis-64"><p className="text-md">{plural(waiting, "file")} {waiting === 1 ? "waits" : "wait"} to be read</p><p className="text-ink-2">Add everything you have first, then start. One analysis reads all of it.</p></div><Button onClick={() => go("files", { status: "uploaded" })}>Show them</Button><Button look="primary" busy={starting} onClick={() => void analyse()}><PlayIcon weight="fill" />Read and analyse</Button></div></Panel>}
      {again && !waiting && <Note icon={Info}>After the last analysis only the events that prove something were kept. To run it again, add the logs once more.</Note>}
      <Sums d={d} />
      <How />
    </div>
  );
}
function Way({ run }: { run: Run }) {
  const pct = run.total ? Math.min(100, Math.round((run.sent / run.total) * 100)) : 0, l = run.results ?? [], n = (f: (r: Result) => boolean) => l.filter(f).length, bad = l.filter((r) => r.status === "error"), part = [[n((r) => SAVED.includes(r.status)), "added"], [n((r) => r.status === "duplicate"), "in the case already"], [n((r) => !SAVED.includes(r.status) && !["duplicate", "error"].includes(r.status)), "skipped"], [bad.length, "not saved"]] as const;
  return (
    <div className="mt-5 border-t pt-5" role="status">
      {run.stage === "upload" ? (
        <><div className="flex items-baseline justify-between gap-4"><p className="font-medium">Adding {plural(run.files, "file")}</p><span className="figure text-lg">{pct}%</span></div><div role="progressbar" aria-label="Adding files" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--track)]"><span className="block h-full rounded-full bg-[var(--progress)] transition-[width] duration-300" style={{ width: `${pct}%` }} /></div><p className="num mt-2 truncate text-sm text-ink-2">{size(run.sent)} of {size(run.total)}{run.current && `, large file ${run.current.at} of ${run.current.of}: ${run.current.name}`}</p><p className="text-sm text-ink-3">You can look at other pages in the meantime. Keep this browser tab open.</p></>
      ) : run.stage === "error" ? <p className="flex gap-3 text-bad-ink"><XCircleIcon aria-hidden weight="fill" className="mt-0.5 size-5 shrink-0" />{run.error}</p> : (
        <><p className="flex gap-3">{bad.length ? <WarningCircleIcon aria-hidden weight="fill" className="mt-0.5 size-5 shrink-0 text-bad" /> : <CheckCircleIcon aria-hidden weight="fill" className="mt-0.5 size-5 shrink-0 text-good" />}<span>{part.filter(([k]) => k).map(([k, w]) => `${int(k)} ${w}`).join(", ") || "No files"}</span></p>{bad.length > 0 && <ul className="mt-3 space-y-2 pl-8">{bad.slice(0, 5).map((r) => <li key={r.path}><p className="truncate font-medium" title={r.path}>{r.path}</p><p className="text-sm text-ink-2">{r.note}</p></li>)}{bad.length > 5 && <li className="text-ink-3">and {int(bad.length - 5)} more</li>}</ul>}</>
      )}
    </div>
  );
}
function Sums({ d }: { d?: FilePage }) {
  const { go } = useCase();
  if (!d || !Object.values(d.counts).some(Boolean)) return null;
  const c = d.counts, open = (status: string) => (c[status] ? () => go("files", { status }) : undefined);
  return <Panel title="In this case already" body="p-0" className="overflow-hidden"><div className="grid grid-cols-2 gap-px border-t bg-line sm:grid-cols-4"><Fact label="Events" value={d.sums.new_events} onClick={() => go("events")} /><Fact label="Not read yet" value={c.uploaded ?? 0} onClick={open("uploaded")} /><Fact label="Unreadable records" value={d.sums.rejected} hot={d.sums.rejected > 0} /><Fact label="Not readable files" value={c.error ?? 0} hot={Boolean(c.error)} onClick={open("error")} /></div></Panel>;
}
const pad = (n: number) => String(n).padStart(2, "0");
function How() {
  const [days] = useState(() => { const t = new Date(), ago = new Date(+t - 90 * 86_400_000); return { month: `${t.getUTCFullYear()}/${pad(t.getUTCMonth() + 1)}`, from: ago.toISOString().slice(0, 10) }; });
  return (
    <Panel title="How to get the logs" about="With the AWS command line, signed in to the account you want to look at">
      <h3 className="font-medium">From the bucket of a trail</h3><p className="text-ink-2">The best source. It has every region and the digest files that prove nobody changed the logs.</p>
      <Command label="command for the bucket">{`aws s3 sync s3://<trail-bucket>/AWSLogs/<account-id>/ ./logs \\\n  --exclude "*" --include "*/${days.month}/*"`}</Command>
      <h3 className="mt-6 font-medium">Without a trail</h3><p className="text-ink-2">The event history of the last 90 days. It has management events only, region by region.</p>
      <Command label="command for the event history">{`for r in $(aws ec2 describe-regions --query "Regions[].RegionName" --output text); do\n  aws cloudtrail lookup-events --region "$r" --start-time ${days.from} \\\n    --output json > "history-$r.json"\ndone`}</Command>
    </Panel>
  );
}
