"use client";
import { TrashIcon } from "@phosphor-icons/react";
import { useQueryClient } from "@tanstack/react-query";
import { useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { api, ApiError } from "@/lib/api";
import { plural } from "@/lib/format";
import { useAct } from "@/lib/hooks";
import { Button, Confirm, Dialog, Field, IconButton, Input, Loading, Problem, Textarea } from "../ui";
import { short, useCase, useCaseGet, utcDate, type CaseItem } from "./kit";

const today = () => `Case ${new Date().toISOString().slice(0, 10)}`;
/** The name is all it takes. Everything else comes from the logs. */
export function NewCase({ onMade, onClose }: { onMade: (id: string) => void; onClose?: () => void }) {
  const [name, setName] = useState(today), make = useAct(() => api.post<{ id: string }>("/assessment/cases", { name: name.trim() }), { done: "Case created", then: (d) => onMade(d.id) });
  const form = <form id="case" onSubmit={(e) => { e.preventDefault(); if (name.trim()) make.mutate(undefined); }}><Field label="Name" help="The account or the suspicion it is about, for example"><Input autoFocus required maxLength={120} value={name} onFocus={(e) => e.target.select()} onChange={(e) => setName(e.target.value)} /></Field>{!onClose && <Button look="primary" type="submit" className="mt-4" busy={make.isPending} disabled={!name.trim()}>Create the case</Button>}</form>;
  return onClose ? <Dialog open onClose={onClose} title="New case" about="A case holds the logs of one AWS account or one suspicion, and everything found in them." footer={<><Button onClick={onClose}>Cancel</Button><Button look="primary" type="submit" form="case" busy={make.isPending} disabled={!name.trim()}>Create</Button></>}>{form}</Dialog> : form;
}

/* Cases on their way out. A large one takes a while: it leaves the list at once and is followed to its end from here. */
let gone: string[] = [];
const watchers = new Set<() => void>(), setGone = (l: string[]) => { gone = l; watchers.forEach((f) => f()); }, watch = (f: () => void) => { watchers.add(f); return () => { watchers.delete(f); }; }, none: string[] = [];
export const useGone = () => useSyncExternalStore(watch, () => gone, () => none);
async function remove(id: string) {
  for (let missed = 0; ;) {
    try { if ((await api.del<{ state?: string }>(`/assessment/cases/${id}`))?.state !== "deleting") return; missed = 0; } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      if (e.code === "CASE_NOT_FOUND") return;
      // No answer is not a no: the server goes on with it, so it is asked again.
      if (!(e.status === 0 || (e.status >= 502 && !e.code.startsWith("ASSESSMENT_"))) || ++missed > 10) throw e;
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
}
export function DeleteCase({ c, onClose, onGone }: { c: CaseItem; onClose: () => void; onGone: () => void }) {
  const qc = useQueryClient(), go = async () => {
    onClose(); setGone([...gone, c.id]); onGone();
    const wait = toast.loading(`Deleting ${c.name}`);
    try { await remove(c.id); toast.success(`${c.name} is deleted`, { id: wait }); } catch (e) { setGone(gone.filter((x) => x !== c.id)); toast.error((e as Error).message, { id: wait }); } finally { void qc.invalidateQueries({ queryKey: ["/assessment/cases"] }); }
  };
  return <Confirm open hold danger onClose={onClose} onYes={() => void go()} title={`Delete ${c.name}?`} yes="Delete it">{plural(c.events, "event")}, {plural(c.files, "file")} and everything found in them are deleted for everybody. This cannot be taken back.</Confirm>;
}

type Settings = { accounts: { id: string; name: string; events: number }[]; allowlist: { id: number; rule_id: string; actor: string; ip: string; note: string; created: string | null }[] };
/** What only the company knows: how its accounts are called, who administers them, and what is normal. */
export function CaseSettings({ onClose }: { onClose: () => void }) {
  const { name, can, again, run } = useCase(), q = useCaseGet<Settings>("/settings"), d = q.data;
  const saved = (what: string) => toast.success(what, { description: again ? "It counts from the next analysis with new logs." : "Run the analysis again to count it in the result.", action: can && !again ? { label: "Run again", onClick: () => void run() } : undefined });
  return (
    <Dialog open side onClose={onClose} title="Accounts, administrators, exceptions" about={name}>
      {q.error ? <Problem error={q.error} retry={() => q.refetch()} className="mx-0" /> : !d ? <Loading rows={8} className="p-0" /> : <div className="space-y-10"><Accounts key={JSON.stringify(d.accounts)} list={d.accounts} saved={saved} /><Admins saved={saved} /><Exceptions list={d.allowlist} saved={saved} /></div>}
    </Dialog>
  );
}
const Head = ({ title, children }: { title: string; children: React.ReactNode }) => <><h3 className="text-md">{title}</h3><p className="mb-4 text-ink-2">{children}</p></>;
type Saved = { saved: (what: string) => void };
function Accounts({ list, saved }: { list: Settings["accounts"] } & Saved) {
  const { id, mayReview } = useCase(), [rows, setRows] = useState(list), [no, setNo] = useState(""), [call, setCall] = useState(""), bad = no.length > 0 && no.length < 12 ? undefined : rows.some((r) => r.id === no) ? "It is in the list already." : undefined, fits = /^\d{12}$/.test(no) && !bad;
  const save = useAct(() => api.put(`/assessment/cases/${id}/accounts`, { accounts: rows.filter((r) => r.name.trim()).map((r) => ({ id: r.id, name: r.name.trim() })) }), { then: () => saved("Names saved") }), same = JSON.stringify(rows.map((r) => [r.id, r.name.trim()])) === JSON.stringify(list.map((r) => [r.id, r.name]));
  const add = () => { if (fits) { setRows([...rows, { id: no, name: call.trim(), events: 0 }]); setNo(""); setCall(""); } };
  return (
    <section>
      <Head title="Your AWS accounts">Their names stand in the results and reports instead of twelve digits. What is not listed counts as foreign.</Head>
      {rows.length > 0 && <ul className="divide-y rounded-lg border">{rows.map((r) => <li key={r.id} className="flex items-center gap-3 px-4 py-2.5"><span className="w-32 shrink-0"><span className="num block font-medium">{r.id}</span><span className="block text-sm text-ink-3">{r.events ? plural(r.events, "event") : "not in the logs"}</span></span><Input aria-label={`Name of account ${r.id}`} disabled={!mayReview} maxLength={80} placeholder="Production" value={r.name} onChange={(e) => setRows(rows.map((x) => (x.id === r.id ? { ...x, name: e.target.value } : x)))} />{mayReview && !r.events && <IconButton label={`Remove account ${r.id}`} onClick={() => setRows(rows.filter((x) => x.id !== r.id))}><TrashIcon /></IconButton>}</li>)}</ul>}
      {mayReview && <><div className="mt-4 grid items-start gap-3 sm:grid-cols-[10rem_1fr_auto]"><Field label="Account number" error={bad}><Input inputMode="numeric" maxLength={12} placeholder="111122223333" value={no} onChange={(e) => setNo(e.target.value.replace(/\D/g, ""))} /></Field><Field label="Name"><Input maxLength={80} placeholder="Staging" value={call} onChange={(e) => setCall(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} /></Field><Button className="sm:mt-7" disabled={!fits} onClick={add}>Add</Button></div><Button look="primary" size="sm" className="mt-4" busy={save.isPending} disabled={same} onClick={() => save.mutate(undefined)}>Save the names</Button></>}
    </section>
  );
}
function Admins({ saved }: Saved) {
  const { id, mayReview } = useCase(), q = useCaseGet<{ admins: string[] }>("/admins"), [text, setText] = useState<string | null>(null), was = (q.data?.admins ?? []).join("\n"), lines = [...new Set((text ?? was).split("\n").map((x) => x.trim()).filter(Boolean))];
  const save = useAct(() => api.put(`/assessment/cases/${id}/admins`, { admins: lines }), { then: () => { setText(null); saved("Administrators saved"); } });
  return (
    <section>
      <Head title="Known administrators">Their administrative changes are expected and count less.</Head>
      {q.error ? <p className="text-ink-2">This list comes from the assessment service, which cannot be reached.</p> : !q.data ? <Loading rows={2} className="p-0" /> : <><Field label="One a line" error={lines.length > 500 ? "At most 500." : undefined}><Textarea rows={4} disabled={!mayReview} spellCheck={false} placeholder={"arn:aws:iam::111122223333:user/maria\nPlatformAdmin"} value={text ?? was} onChange={(e) => setText(e.target.value)} /></Field>{mayReview && <Button look="primary" size="sm" className="mt-4" busy={save.isPending} disabled={lines.join("\n") === was || lines.length > 500} onClick={() => save.mutate(undefined)}>Save the administrators</Button>}</>}
    </section>
  );
}
function Exceptions({ list, saved }: { list: Settings["allowlist"] } & Saved) {
  const { id, mayReview } = useCase(), empty = { rule_id: "", actor: "", ip: "", note: "" }, [v, setV] = useState(empty), at = `/assessment/cases/${id}/allowlist`, clean = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x.trim()])) as typeof empty;
  const add = useAct(() => api.post(at, clean), { then: () => { setV(empty); saved("Exception added"); } }), drop = useAct((x: number) => api.del(`${at}/${x}`), { then: () => saved("Exception removed") }), set = (k: keyof typeof empty) => (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: e.target.value });
  return (
    <section>
      <Head title="Exceptions">What was confirmed as normal. It is set aside and does not change the result.</Head>
      {list.length > 0 ? <ul className="divide-y rounded-lg border">{list.map((r) => <li key={r.id} className="flex items-start gap-3 px-4 py-3"><div className="min-w-0 flex-1"><p className="font-medium wrap-anywhere">{[r.rule_id && `Detection ${r.rule_id}`, r.actor && short(r.actor), r.ip].filter(Boolean).join(", ")}</p><p className="text-ink-2">{r.note}</p>{r.created && <p className="text-sm text-ink-3">{utcDate(r.created)}</p>}</div>{mayReview && <IconButton label="Remove this exception" disabled={drop.isPending} onClick={() => drop.mutate(r.id)}><TrashIcon /></IconButton>}</li>)}</ul> : <p className="rounded-lg border bg-soft px-4 py-3 text-ink-2">There are no exceptions.</p>}
      {mayReview && <form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); add.mutate(undefined); }}><Field label="Detection" optional><Input maxLength={120} placeholder="IAM-ADMIN-02" value={v.rule_id} onChange={set("rule_id")} /></Field><Field label="Address" optional><Input maxLength={64} placeholder="203.0.113.7" value={v.ip} onChange={set("ip")} /></Field><div className="sm:col-span-2"><Field label="Identity" optional><Input maxLength={512} placeholder="111122223333:role/backup" value={v.actor} onChange={set("actor")} /></Field></div><div className="sm:col-span-2"><Field label="Why is it normal?"><Input required maxLength={2000} placeholder="The nightly backup, confirmed by its owner" value={v.note} onChange={set("note")} /></Field></div><div className="sm:col-span-2"><Button size="sm" type="submit" busy={add.isPending} disabled={!clean.note || !(clean.rule_id || clean.actor || clean.ip)}>Add the exception</Button></div></form>}
    </section>
  );
}
