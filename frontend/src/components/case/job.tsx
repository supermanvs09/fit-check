"use client";
import { ShieldCheckIcon } from "@phosphor-icons/react";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { api, ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { int, plural } from "@/lib/format";
import { used } from "../idle";
import { Panel, Tile } from "../ui";
import { lasted, type Analysis, type Job } from "./kit";
import { uploading } from "./upload";

const at = (id: string) => `/assessment/cases/${id}/analyze`;
/**
 * The analysis of the open case. It runs on the server: this only starts it, asks how far it is, and says how it ended.
 * One that is running already, started here before or by somebody else, is followed from the moment the case is opened.
 */
export function useJob(id: string | null, follow: boolean) {
  const qc = useQueryClient(), [state, setState] = useState<{ id: string; job: Job } | null>(null), [starting, setStarting] = useState(false), turn = useRef(0), timer = useRef<ReturnType<typeof setTimeout>>(undefined), busy = useRef(false);
  const job = state && state.id === id ? state.job : null, fresh = useCallback(() => { void qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("/assessment") }); }, [qc]);
  const watch = useCallback((id: string, wait = 0, doubt?: string) => {
    const mine = ++turn.current; let missed = 0;
    clearTimeout(timer.current);
    const ask = async () => {
      let j: Job;
      try { j = await api.get<Job>(`${at(id)}/status`); } catch {
        if (turn.current !== mine) return;
        if (++missed === 4) toast("The assessment service does not answer right now. The result appears here when it is back.");
        timer.current = setTimeout(ask, 3000); return;
      }
      if (turn.current !== mine) return;
      missed = 0;
      if (j.state === "running") { used(); setState({ id, job: j }); timer.current = setTimeout(ask, 1500); return; }
      setState({ id, job: j }); fresh();
      if (j.state === "done") { const n = j.read?.errors ?? 0; toast.success(`The analysis is complete${j.verdict ? `: ${j.verdict}` : ""}`, { description: n ? `${plural(n, "file")} could not be read. The tab Files says why.` : undefined }); }
      else if (j.state === "error") toast.error(/LocalDiskFull/.test(j.error ?? "") ? "The assessment service ran out of space, so nothing new was saved. Your files are kept. Its storage has to be made larger first." : "The analysis stopped before it was finished. Your files are kept. Please start it again.");
      else toast.error(doubt ?? "The analysis was interrupted before it was finished. Your files are kept. Please start it again.");
    };
    timer.current = setTimeout(ask, wait);
  }, [fresh]);
  useEffect(() => {
    if (!id || !follow) return;
    let live = true;
    api.get<Job>(`${at(id)}/status`).then((j) => { if (live && j?.state === "running") { setState({ id, job: j }); watch(id, 1500); } }, () => null);
    const count = turn; return () => { live = false; count.current++; clearTimeout(timer.current); };
  }, [id, follow, watch]);
  const run = useCallback(async () => {
    if (!id || busy.current) return false;
    if (uploading(id)) { toast("Files are still being added to this case. Start the analysis when they have arrived."); return false; }
    busy.current = true; setStarting(true);
    const going = (wait: number, doubt?: string) => { setState({ id, job: { state: "running", stage: "Starting", pct: 0 } }); watch(id, wait, doubt); return true; };
    try {
      const now = await api.get<Job>(`${at(id)}/status`);
      if (now.state === "running") return going(0);
      try { await api.post(at(id)); return going(800); } catch (e) {
        // Without a clear answer it may have started all the same: it is followed, never started twice.
        if (e instanceof ApiError && ([0, 502, 504].includes(e.status) || e.status === 503 && e.code !== "ASSESSMENT_SERVICE_NOT_CONFIGURED")) return going(3000, e.message);
        if (e instanceof ApiError && e.status === 409 && /running/i.test(e.message)) return going(0);
        throw e;
      }
    } catch (e) { toast.error((e as Error).message); fresh(); return false; } finally { busy.current = false; setStarting(false); }
  }, [id, watch, fresh]);
  return { job, run, starting };
}

const reading = (j: Job) => Boolean(j.reading) || /^(Reading|Waiting|Preparing)/.test(j.stage ?? "");
/** It cannot say how far it is while it reads one large file or sorts the events. */
const moving = (j: Job) => reading(j) || /^Indexing/.test(j.stage ?? "");
const said = (j: Job) => [reading(j) ? (j.stage || "Reading the files").replace(/^Reading uploaded files \((\d+) of (\d+)\)/, "Reading file $1 of $2") : j.stage || "Starting", reading(j) ? j.read_events != null && `${int(j.read_events)} events read` : j.stage_no === 2 && Number(j.total) > 0 && `${int(j.done)} of ${int(j.total)} events`, j.elapsed != null && lasted(j.elapsed)].filter(Boolean).join(" · ");
/** The results are there already, only the tidying up is still going on. */
export const saved = (j: Job | null, a?: Analysis | null) => Boolean(j?.state === "running" && j.stage_no === 6 && a?.ran_at && Date.parse(a.ran_at) / 1000 >= Number(j.started) - 5);
export function Progress({ job, a, className }: { job: Job; a?: Analysis | null; className?: string }) {
  if (saved(job, a)) return <Panel className={className}><div className="flex items-start gap-4"><Tile icon={ShieldCheckIcon} hue={145} /><div className="min-w-0"><p className="font-medium">The results are ready</p><p className="text-ink-2">What you see is final. Events that prove nothing are being removed, which can take long for many logs. New files and analyses wait until then.</p></div></div></Panel>;
  const pct = Math.round(Math.max(0, Math.min(100, Number(job.pct) || 0))), flows = moving(job), steps = !reading(job) ? job.stages : undefined;
  return (
    <Panel className={className}>
      <div role="status" className="flex items-baseline justify-between gap-4"><p className="text-md">{reading(job) ? "Reading the files" : "Analysing the logs"}</p>{!flows && <span className="figure text-lg">{pct}%</span>}</div>
      <div role="progressbar" aria-label="Analysis" {...(!flows && { "aria-valuenow": pct, "aria-valuemin": 0, "aria-valuemax": 100 })} className="relative mt-3 h-1.5 overflow-hidden rounded-full bg-[var(--track)]"><span className={cn("absolute inset-y-0 left-0 rounded-full bg-[var(--progress)]", flows ? "flow w-1/3" : "transition-[width] duration-500")} style={flows ? undefined : { width: `${pct}%` }} /></div>
      <p className="mt-2 truncate text-sm text-ink-2" title={job.stage}>{said(job)}</p>
      {steps && <ol className="mt-4 grid gap-x-6 gap-y-2 border-t pt-4 sm:grid-cols-2 lg:grid-cols-3">{steps.map((s, i) => { const on = i + 1 === job.stage_no, done = i + 1 < (job.stage_no ?? 0); return <li key={s} className={cn("flex items-center gap-2.5", !on && !done && "text-ink-3")}><span aria-hidden className={cn("size-2 shrink-0 rounded-full", done ? "bg-good" : on ? "animate-pulse bg-brand" : "bg-line-strong")} />{s}<span className="sr-only">{done ? ", done" : on ? ", now" : ""}</span></li>; })}</ol>}
    </Panel>
  );
}
