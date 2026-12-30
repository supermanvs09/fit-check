"use client";
import { ArrowsClockwiseIcon, BinocularsIcon, DatabaseIcon, DownloadSimpleIcon, FileCsvIcon, FileHtmlIcon, FileXlsIcon, PlayIcon, PlusIcon, SlidersHorizontalIcon, TrashIcon, UploadSimpleIcon } from "@phosphor-icons/react";
import { ChevronsUpDown } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { EVENT_KEYS } from "@/components/case/event-filters";
import { EventDrawer, Events } from "@/components/case/events";
import { FindingDrawer, Findings } from "@/components/case/findings";
import { CaseSettings, DeleteCase, NewCase, useGone } from "@/components/case/forms";
import { Incidents } from "@/components/case/incidents";
import { Progress, useJob } from "@/components/case/job";
import { CaseContext, TABS, useCase, utcDate, VERDICTS, type Analysis, type CaseList, type Filters, type Summary, type Tab } from "@/components/case/kit";
import { Files, Identities } from "@/components/case/lists";
import { Overview } from "@/components/case/overview";
import { AddLogs } from "@/components/case/upload";
import { Badge, Button, Empty, Menu, Page, Panel, Problem, Skeleton, Tabs } from "@/components/ui";
import { api, type ApiError } from "@/lib/api";
import { int, plural } from "@/lib/format";
import { useCan, useFits, useGet } from "@/lib/hooks";

const KEEP = "nhi.case", FILTERS = ["severity", "min", "q", "status", "nature", "kind", "sort", ...EVENT_KEYS], ABOUT = "Add the logs of an AWS account and see whether somebody got in, how, and what they reached.";
const word = (v: string) => (v === "No evidence of compromise" ? "Nothing found" : v);

export default function Investigations() {
  const params = useSearchParams(), router = useRouter(), can = useCan()("write"), gone = useGone(), list = useGet<CaseList>("/assessment/cases"), d = list.data, cases = useMemo(() => (d?.cases ?? []).filter((c) => !gone.includes(c.id)), [d, gone]), [kept] = useState(() => (typeof window === "undefined" ? "" : localStorage.getItem(KEEP) ?? ""));
  const asked = params.get("case"), c = cases.find((x) => x.id === asked) ?? (asked ? undefined : cases.find((x) => x.id === kept) ?? cases.find((x) => x.verdict) ?? cases[0]), fresh = params.get("new") === "1", make = (v: boolean) => { const q = new URLSearchParams(params); if (v) q.set("new", "1"); else q.delete("new"); router.replace(`/investigations?${q}`, { scroll: false }); }, open = (id: string, tab?: Tab) => router.push(`/investigations?case=${encodeURIComponent(id)}${tab ? `&tab=${tab}` : ""}`), write = can && Boolean(d?.service);
  useEffect(() => { if (c) localStorage.setItem(KEEP, c.id); }, [c]);
  // Without the service there is no new case. The page of a case says what is missing.
  useEffect(() => { if (fresh && c && d && !d.service) router.replace(`/investigations?case=${encodeURIComponent(c.id)}&tab=upload`); }, [fresh, c, d, router]);
  if (list.error && !d) return <Page wide title="Threat investigation" about={ABOUT}><Panel><Problem error={list.error} retry={() => list.refetch()} /></Panel></Page>;
  if (!d) return <Page wide title="Threat investigation" about={ABOUT}><Skeleton className="h-10 w-full max-w-xl" /><Skeleton className="mt-5 h-80 w-full" /></Page>;
  if (!d.tables) return <Page wide title="Threat investigation" about={ABOUT}><Panel><Empty icon={DatabaseIcon} title="The tables are not there yet">This page reads the tables of the assessment service, whose names begin with awsca_, in the schema of your company. They appear with the first start of that service.</Empty></Panel></Page>;
  if (!c) return (
    <Page wide title="Threat investigation" about={ABOUT}>
      {asked && cases.length > 0 ? <Panel><Empty icon={BinocularsIcon} title="This case is not here any more" action={<Button onClick={() => open(cases[0].id)}>Open {cases[0].name}</Button>}>It was deleted, or the address is wrong.</Empty></Panel> : (
        <Panel><div className="mx-auto max-w-lg py-8"><span aria-hidden className="mb-5 grid size-12 place-items-center rounded-lg border bg-soft"><BinocularsIcon className="size-6 text-ink-2" /></span><h2 className="text-xl">{write ? "Create your first case" : "There are no cases yet"}</h2><p className="mb-6 mt-1 text-ink-2">A case holds the logs of one AWS account or one suspicion, and everything found in them.{!write && (d.service ? " People with the role Analyst or Administrator can create one." : " To create one, connect the assessment service.")}</p>{write && <NewCase onMade={(id) => open(id, "upload")} />}</div></Panel>
      )}
    </Page>
  );
  return <><Case key={c.id} c={c} cases={cases} write={write} may={can} mayReview={can && d.review} service={d.service} onNew={() => make(true)} open={open} />{fresh && write && <NewCase onClose={() => make(false)} onMade={(id) => open(id, "upload")} />}</>;
}

function Case({ c, cases, write, may, mayReview, service, onNew, open }: { c: CaseList["cases"][number]; cases: CaseList["cases"]; write: boolean; may: boolean; mayReview: boolean; service: boolean; onNew: () => void; open: (id: string, tab?: Tab) => void }) {
  const params = useSearchParams(), router = useRouter(), id = c.id, at = `/assessment/cases/${id}`, docked = useFits("(min-width: 1360px)"), [box, setBox] = useState<"settings" | "delete" | null>(null), [saving, setSaving] = useState(false);
  const { job, run, starting } = useJob(id, service), counting = (_: unknown, e?: ApiError | null) => (e?.code === "ASSESSMENT_COUNTING" ? 3000 : 0);
  const sq = useGet<Summary>(`${at}/summary`, undefined, { every: counting, keep: false }), aq = useGet<Analysis | null>(`${at}/analysis`, undefined, { every: counting, keep: false }), s = sq.data, a = aq.data, busy = [sq.error, aq.error].some((e) => e?.code === "ASSESSMENT_COUNTING"), error = busy ? null : (!s && sq.error) || (a === undefined && aq.error) || null;
  const wanted = params.get("tab") as Tab, tab: Tab = TABS.includes(wanted) ? wanted : c.events > 0 || a ? "overview" : "upload", waiting = s?.pending_uploads ?? 0, again = Boolean(a && (a.needs_new_files ?? a.pruned) && !waiting);
  const text = params.toString(), filters = useMemo(() => { const q = new URLSearchParams(text), f: Filters = {}; for (const [k, v] of q) if (v && FILTERS.includes(k)) f[k] = v; return f; }, [text]);
  const path = useCallback((v: Record<string, string | undefined>) => { const q = new URLSearchParams({ case: id }); for (const [k, x] of Object.entries(v)) if (x) q.set(k, x); return `/investigations?${q}`; }, [id]);
  const go = useCallback((t: Tab, more: Filters = {}) => { router.push(path({ tab: t, ...more })); }, [router, path]);
  // What was changed last stands last in the address, and with it in the row of filters.
  const patch = useCallback((v: Record<string, string | undefined>) => { const next: Record<string, string | undefined> = { tab, ...filters }; for (const [k, x] of Object.entries(v)) { delete next[k]; if (x) next[k] = x; } router.replace(path(next), { scroll: false }); }, [router, path, tab, filters]);
  const narrow = useCallback((v: Record<string, string | undefined>) => (tab === "events" ? patch(v) : go("events", Object.fromEntries(Object.entries(v).filter(([, x]) => x)) as Filters)), [tab, patch, go]);
  const show = useCallback((v: Record<string, string>) => { const q = new URLSearchParams(text); q.set("case", id); q.set("tab", tab); q.delete("f"); q.delete("e"); for (const [k, x] of Object.entries(v)) if (x) q.set(k, x); router[params.get("f") || params.get("e") ? "replace" : "push"](`/investigations?${q}`, { scroll: false }); }, [router, params, text, id, tab]);
  const finding = useCallback((f: string) => show({ f }), [show]), event = useCallback((e: string) => show({ e }), [show]), shut = () => show({});
  const nav = useMemo(() => ({ id, name: c.name, tab, filters, job, can: write, service, mayReview, pending: waiting > 0, waiting, again, starting, go, patch, narrow, finding, event, run }), [id, c.name, tab, filters, job, write, service, mayReview, waiting, again, starting, go, patch, narrow, finding, event, run]);
  useEffect(() => { const key = (e: KeyboardEvent) => { if (e.key !== "/" || e.metaKey || e.ctrlKey || (e.target as HTMLElement).closest("input,textarea,select,[contenteditable],[role=dialog]")) return; const i = document.querySelector<HTMLInputElement>("main [data-search]"); if (i) { e.preventDefault(); i.focus(); } }; addEventListener("keydown", key); return () => removeEventListener("keydown", key); }, []);
  const load = async (file: string, name: string) => { setSaving(true); try { await api.save(`${at}/export/${file}`, name); } catch (e) { toast.error((e as Error).message); } finally { setSaving(false); } };
  const running = job?.state === "running", n = a ? Object.entries(a.counts).reduce((k, [, v]) => k + v, 0) : undefined, more = (l: Summary["accounts"]) => l.length > 0 && `${l[0].name ?? l[0].v}${l.length > 1 ? ` and ${l.length - 1} more` : ""}`;
  const about = !s ? (c.events ? plural(c.events, "event") : ABOUT) : !s.events ? "No events yet" : [plural(s.events, "event"), `${utcDate(s.first)} to ${utcDate(s.last)}`, more(s.accounts), more(s.regions)].filter(Boolean).join(" · ");
  const openFinding = params.get("f") ?? "", openEvent = params.get("e") ?? "", beside = docked && tab === "findings" && Boolean(a), needs = ["overview", "incidents", "findings"].includes(tab), /** The page itself offers it already. */ lone = tab === "upload" || (Boolean(s) && !s!.events) || (a === null && needs);
  return (
    <CaseContext.Provider value={nav}>
      <Page wide title={<span className="flex flex-wrap items-center gap-3"><Menu align="start" trigger={<button type="button" aria-label={`Case ${c.name}. Choose another one`} className="-mx-2 flex min-w-0 items-center gap-2 rounded-md px-2 text-left transition-colors hover:bg-active"><span className="truncate">{c.name}</span><ChevronsUpDown aria-hidden className="size-4 shrink-0 text-ink-3" /></button>} items={[...cases.filter((x) => x.id !== id).slice(0, 12).map((x) => ({ label: <span className="block max-w-64 truncate">{x.name}</span>, end: <span className="whitespace-nowrap">{x.verdict ? word(x.verdict) : x.events || x.files ? "Not analysed" : "Empty"}</span>, icon: <BinocularsIcon />, onSelect: () => open(x.id) })), ...(cases.length > 1 ? [null] : []), ...(write ? [{ label: "New case", icon: <PlusIcon />, onSelect: onNew }] : []), { label: "Accounts and exceptions", icon: <SlidersHorizontalIcon />, onSelect: () => setBox("settings") }, ...(write ? [null, { label: "Delete this case", danger: true, icon: <TrashIcon />, onSelect: () => setBox("delete") }] : [])]} />{a && <Badge tone={VERDICTS[a.verdict]?.[0] ?? "neutral"}>{a.verdict}</Badge>}</span>} about={about}
        actions={<>{a && <Menu trigger={<Button busy={saving}><DownloadSimpleIcon />Report</Button>} items={[{ label: "Report to read or print", icon: <FileHtmlIcon />, onSelect: () => void load("report", "report.html") }, { label: "Excel workbook", icon: <FileXlsIcon />, onSelect: () => void load("case.xlsx", "case.xlsx") }, { label: "Findings as CSV", icon: <FileCsvIcon />, onSelect: () => void load("findings.csv", "findings.csv") }]} />}{write && !running && !lone && (waiting > 0 ? <Button look="primary" busy={starting} onClick={() => void run()}><PlayIcon weight="fill" />Read and analyse</Button> : again || !c.events ? <Button look={a ? "plain" : "primary"} onClick={() => go("upload")}><UploadSimpleIcon />Add logs</Button> : <Button busy={starting} onClick={() => void run()}><ArrowsClockwiseIcon />{a ? "Run again" : "Analyse"}</Button>)}</>}>
        <Tabs label="Parts of the case" value={tab} onChange={(t) => go(t as Tab)} className="mb-5" items={[{ key: "overview", label: "Overview" }, { key: "incidents", label: "Incidents", count: a?.stories.length }, { key: "findings", label: "Findings", count: n }, { key: "identities", label: "Identities", count: s?.identities }, { key: "events", label: "Events" }, { key: "files", label: "Files" }, ...(may || tab === "upload" ? [{ key: "upload", label: "Add logs" }] : [])]} />
        {busy ? <Panel><p role="status" className="py-8 text-center text-ink-2">Counting the events of this case. This takes a moment the first time.</p></Panel> : error ? <Panel><Problem error={error} retry={() => { void sq.refetch(); void aq.refetch(); }} /></Panel> : !s || a === undefined ? <><Skeleton className="h-52 w-full rounded-lg" /><Skeleton className="mt-5 h-72 w-full rounded-lg" /></> : (
          <>
            {tab === "upload" ? <AddLogs /> : tab === "files" ? <Files /> : tab === "events" && s.events ? <Events s={s} /> : tab === "identities" && s.events ? <Identities /> : !a && needs || !s.events ? <None waiting={waiting} events={s.events} service={service} /> : a && tab === "overview" ? <Overview a={a} s={s} /> : a && tab === "incidents" ? <Incidents a={a} picked={params.get("incident") ?? undefined} /> : a && <Findings a={a} open={openFinding} />}
          </>
        )}
      </Page>
      {openFinding && !beside && <FindingDrawer key={openFinding} id={openFinding} onClose={shut} />}{openEvent && <EventDrawer key={openEvent} id={openEvent} onClose={shut} />}
      {box === "settings" && <CaseSettings onClose={() => setBox(null)} />}{box === "delete" && <DeleteCase c={c} onClose={() => setBox(null)} onGone={() => router.push("/investigations")} />}
    </CaseContext.Provider>
  );
}

/** Before there is a result. */
function None({ waiting, events, service }: { waiting: number; events: number; service: boolean }) {
  const { job, go, run, starting, can } = useCase();
  if (job?.state === "running") return <Progress job={job} />;
  return <Panel><Empty icon={waiting || events ? PlayIcon : UploadSimpleIcon} title={waiting ? `${plural(waiting, "file")} ${waiting === 1 ? "waits" : "wait"} to be read` : events ? "Not analysed yet" : "There are no logs yet"} action={can && (waiting || events ? <><Button look="primary" busy={starting} onClick={() => void run()}><PlayIcon weight="fill" />{waiting ? "Read and analyse" : "Analyse"}</Button><Button onClick={() => go("upload")}>Add more logs</Button></> : <Button look="primary" onClick={() => go("upload")}><UploadSimpleIcon />Add logs</Button>)}>{waiting ? "Reading them and looking for an attacker is one step." : events ? `${int(events)} events are in the case.` : "Add CloudTrail files to begin."}{!can && (service ? " People with the role Analyst or Administrator can go on here." : " The assessment service has to be connected for that.")}</Empty></Panel>;
}
