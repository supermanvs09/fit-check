"use client";
import { ArrowLeft, CheckCircle2, Info, Search, ShieldCheck, XCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { api } from "@/lib/api";
import { useAct, useMe, useNames } from "@/lib/hooks";
import type { CheckResult, Connection, ConnectionFull, Platform } from "@/lib/types";
import { PlatformTile } from "./brand";
import { Steps } from "./finding";
import { Badge, Button, Dialog, Field, Input, Note, Rows, Segmented, Select } from "./ui";

export const GROUP: Record<string, string> = { cloud: "Cloud", directory: "Sign-in and directories", workload: "Workloads", delivery: "Code and delivery", data: "Data, messages and secrets" };
export const EVERY: [string, string][] = [["15", "Every 15 minutes"], ["60", "Every hour"], ["360", "Every 6 hours"], ["720", "Every 12 hours"], ["1440", "Once a day"]];
const KEEP: [string, string, string][] = [["env", "Variable on the server", "The person who runs the server sets it"], ["file", "File on the server", "In the folder for secrets"], ["vault", "HashiCorp Vault", "Read by the collector"], ["aws-sm", "AWS Secrets Manager", "Read by the collector"], ["azure-kv", "Azure Key Vault", "Read by the collector"], ["gcp-sm", "Google Secret Manager", "Read by the collector"]];
const MORE: Record<string, [key: string, label: string, hint: string, help: string]> = { aws: ["regions", "Regions", "eu-west-1, eu-central-1", "Empty reads every region that is switched on."], kubernetes: ["namespaces", "Namespaces", "payments, shop", "Empty reads all of them."], postgres: ["databases", "Databases", "orders, billing", "Empty reads the one in the address."], rabbitmq: ["vhosts", "Virtual hosts", "/", "Empty reads all of them."] };

export function Tested({ r }: { r: CheckResult }) {
  return <ul className="space-y-3">{r.steps.map((s) => <li key={s.title} className="flex gap-3">{s.ok ? <CheckCircle2 aria-hidden className="mt-0.5 size-4.5 shrink-0 text-good" /> : <XCircle aria-hidden className="mt-0.5 size-4.5 shrink-0 text-bad" />}<div className="min-w-0"><p className="font-medium">{s.title}<span className="sr-only">{s.ok ? ", worked" : ", failed"}</span></p>{s.detail && <p className="break-words text-ink-2">{s.detail}</p>}</div></li>)}</ul>;
}
type Draft = { scope_id: string; display_name: string; endpoint_url: string; keep: string; ref: string; region: string; environment: string; every: string; ca_file: string; more: string };
const strip = (r?: string | null) => { const [k, ...rest] = (r ?? "").split(":"); return [k, rest.join(":")]; };
const list = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

/** What a connection needs, as sent to the server. */
function body(p: Platform, d: Draft, prefix: string) {
  const m = MORE[p.key], settings = { ...(m && d.more.trim() ? { [m[0]]: list(d.more) } : {}), ...(d.ca_file.trim() ? { ca_file: d.ca_file.trim() } : {}) };
  return { scope_id: d.scope_id.trim(), display_name: d.display_name.trim(), ...(p.endpoint_fixed ? {} : { endpoint_url: d.endpoint_url.trim() }), credential_ref: `${d.keep}:${d.keep === "env" ? prefix : ""}${d.ref.trim()}`, region: d.region.trim(), environment: d.environment, sync_interval_minutes: Number(d.every), settings };
}
function useDraft(c?: Connection) {
  const slug = useMe().data?.workspace.slug ?? "", prefix = `NHI_READER_${slug.toUpperCase().replace(/-/g, "_")}__`, [keep, ref] = strip(c?.credential_ref), m = c && MORE[c.platform], v = m && c.settings[m[0]];
  const [d, setD] = useState<Draft>({ scope_id: c?.scope_id ?? "", display_name: c?.display_name ?? "", endpoint_url: c?.endpoint_url ?? "", keep: keep || "env", ref: ref.replace(/^NHI_READER_[A-Z0-9_]+?__/, ""), region: c?.region ?? "", environment: c?.environment ?? "production", every: String(c?.sync_interval_minutes ?? 360), ca_file: String(c?.settings.ca_file ?? ""), more: Array.isArray(v) ? v.join(", ") : String(v ?? "") });
  return { d, prefix, put: (k: keyof Draft) => (e: { target: { value: string } }) => setD((x) => ({ ...x, [k]: e.target.value })) };
}
function Fields({ p, d, put, prefix, old }: { p: Platform; d: Draft; put: (k: keyof Draft) => (e: { target: { value: string } }) => void; prefix: string; old?: boolean }) {
  const m = MORE[p.key], own = ["env", "file"].includes(d.keep), kinds = p.collects ? KEEP.slice(0, 2) : KEEP;
  return (
    <div className="space-y-4">
      <Field label="Name" help="How you call it here."><Input required maxLength={255} value={d.display_name} onChange={put("display_name")} placeholder={p.key === "aws" ? "Production" : p.short} /></Field>
      <Field label={p.scope_label} help={old ? "Cannot be changed. Everything that was read belongs to it." : undefined}><Input required disabled={old} value={d.scope_id} onChange={put("scope_id")} placeholder={p.scope_hint} /></Field>
      {!p.endpoint_fixed && <Field label="Address"><Input required value={d.endpoint_url} onChange={put("endpoint_url")} placeholder={p.endpoint_hint} spellCheck={false} /></Field>}
      <Field label="Where the sign-in is kept" help={KEEP.find(([k]) => k === d.keep)?.[2]}><Select value={d.keep} onChange={put("keep")}>{kinds.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <Field label={d.keep === "env" ? "Name of the variable" : d.keep === "file" ? "Name of the file" : "Path of the secret"} help={d.keep === "env" ? <>The server reads <code className="break-all">{prefix}{d.ref || "…"}</code></> : "Never the secret itself, only where it is."}><Input required value={d.ref} onChange={(e) => put("ref")({ target: { value: d.keep === "env" ? e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, "_").replace(prefix, "") : e.target.value } })} placeholder={d.keep === "env" ? `${p.key.toUpperCase()}_TOKEN` : d.keep === "file" ? `${p.key}-token` : `kv/nhi/${p.key}`} spellCheck={false} /></Field>
      <div className="grid gap-4 sm:grid-cols-2"><Field label="Used for"><Select value={d.environment} onChange={put("environment")}><option value="production">Production</option><option value="staging">Staging</option><option value="development">Development</option><option value="">Mixed</option></Select></Field><Field label="Read it"><Select value={d.every} onChange={put("every")}>{EVERY.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field></div>
      {(m || p.collects) && <details className="rounded-md border px-3.5 py-2.5"><summary className="cursor-pointer select-none font-medium">More settings</summary><div className="mt-3 space-y-4 pb-1.5">{m && <Field label={m[1]} optional help={m[3]}><Input value={d.more} onChange={put("more")} placeholder={m[2]} /></Field>}{p.collects && own && <Field label="Certificate of your own authority" optional help="Name of a file in the folder for secrets, if the address does not use a public certificate."><Input value={d.ca_file} onChange={put("ca_file")} placeholder="internal-ca.pem" /></Field>}</div></details>}
    </div>
  );
}
/** Four steps: which platform, prepare it there, fill in where it is, test it. Nothing is saved before the test was seen. */
export function Connect({ start, onClose }: { start: string; onClose: () => void }) {
  const n = useNames(), first = n.of(start), [p, setP] = useState<Platform | null>(null), at = p ?? first ?? null;
  if (!at) return <Choose all={n.meta?.platforms ?? []} onPick={setP} onClose={onClose} />;
  return <Walk key={at.key} p={at} onClose={onClose} back={() => setP(null)} canBack={!first} />;
}
function Choose({ all, onPick, onClose }: { all: Platform[]; onPick: (p: Platform) => void; onClose: () => void }) {
  const [q, setQ] = useState(""), shown = useMemo(() => all.filter((p) => `${p.name} ${p.short} ${p.about}`.toLowerCase().includes(q.trim().toLowerCase())), [all, q]);
  return (
    <Dialog open side onClose={onClose} title="Connect a platform" about="A read-only account is enough. This product never changes anything there.">
      <div className="relative mb-6"><Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" /><Input aria-label="Find a platform" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a platform" className="pl-9" /></div>
      {Object.entries(GROUP).map(([g, label]) => { const items = shown.filter((p) => p.group === g); return items.length > 0 && <section key={g} className="mb-6"><h3 className="mb-2 text-sm text-ink-3">{label}</h3><ul className="space-y-1.5">{items.map((p) => <li key={p.key}><button type="button" onClick={() => onPick(p)} className="flex w-full items-center gap-3.5 rounded-md border bg-surface px-3.5 py-3 text-left transition-colors hover:border-line-strong hover:bg-soft"><PlatformTile name={p.key} className="size-10" /><span className="min-w-0 flex-1"><span className="block font-medium">{p.name}</span><span className="block text-sm text-ink-2">{p.about}</span></span></button></li>)}</ul></section>; })}
      {!shown.length && <p className="text-ink-2">No platform fits. Try another word.</p>}
    </Dialog>
  );
}
const STAGES = ["Prepare", "Details", "Test"];
function Walk({ p, onClose, back, canBack }: { p: Platform; onClose: () => void; back: () => void; canBack: boolean }) {
  const router = useRouter(), { d, put, prefix } = useDraft(), [step, setStep] = useState(0), full = () => ({ platform: p.key, ...body(p, d, prefix) });
  const test = useAct(() => api.post<CheckResult>("/connections/check", full()), { quiet: true }), save = useAct(() => api.post<{ id: string }>("/connections", full()), { done: p.collects ? "Connected. The first read has started." : "Saved. The collector takes it with its next run.", then: (r) => { onClose(); router.push(`/integrations/${r.id}`); } });
  const good = test.data?.steps.every((s) => s.ok), form = "connect-form";
  return (
    <Dialog open side onClose={onClose} title={`Connect ${p.name}`}
      footer={<>{step > 0 ? <Button onClick={() => setStep(step - 1)} className="mr-auto"><ArrowLeft />Back</Button> : canBack && <Button onClick={back} className="mr-auto"><ArrowLeft />Other platform</Button>}{step === 0 ? <Button look="primary" onClick={() => setStep(1)}>I have done this</Button> : step === 1 ? <Button look="primary" type="submit" form={form}>{p.collects ? "Test the connection" : "Continue"}</Button> : <><Button busy={test.isPending} onClick={() => test.mutate()} className={p.collects ? undefined : "hidden"}>Test again</Button><Button look="primary" busy={save.isPending} disabled={p.collects && !test.data} onClick={() => save.mutate()}>{p.collects && !good ? "Save anyway" : "Connect"}</Button></>}</>}>
      <div className="mb-6 flex items-center gap-3.5"><PlatformTile name={p.key} className="size-11" /><ol className="grid flex-1 grid-cols-3 gap-2">{STAGES.map((s, i) => <li key={s} aria-current={i === step ? "step" : undefined} className="text-sm"><span aria-hidden className={`mb-1.5 block h-1 rounded-full ${i <= step ? "bg-[var(--progress)]" : "bg-[var(--track)]"}`} /><span className={i === step ? "font-medium" : "text-ink-3"}>{i === 2 && !p.collects ? "Check" : s}</span></li>)}</ol></div>
      {step === 0 && <>
        <Rows className="gap-y-4 sm:grid-cols-[8rem_1fr]" items={[["Needs", p.access], ["Reads", <span key="r" className="flex flex-wrap gap-1.5">{p.reads.map((r) => <Badge key={r}>{r}</Badge>)}</span>], ["Never", "Changes anything, or reads the value of a secret"]]} />
        <h3 className="mb-4 mt-7 text-md">On {p.short}</h3><Steps steps={p.setup} />
        <Note icon={ShieldCheck} className="mt-6">Put the sign-in into a variable or a file on the server, or into your secret store. You only enter its name here.</Note>
      </>}
      {step === 1 && <form id={form} onSubmit={(e) => { e.preventDefault(); setStep(2); if (p.collects) test.mutate(); }}><Fields p={p} d={d} put={put} prefix={prefix} /></form>}
      {step === 2 && (p.collects ? test.isPending ? <p role="status" className="text-ink-2">Trying to sign in and read a little.</p> : test.error ? <Note tone="bad">{test.error.message}</Note> : test.data && <><Tested r={test.data} />{!good && <Note className="mt-6">Fix what failed and test again. You can also save it now and finish later.</Note>}</> : <>
        <Rows className="gap-y-4 sm:grid-cols-[9rem_1fr]" items={[["Name", d.display_name], [p.scope_label, d.scope_id], ["Sign-in kept in", <code key="c" className="break-all text-sm">{body(p, d, prefix).credential_ref}</code>], ["Read it", EVERY.find(([k]) => k === d.every)?.[1]]]} />
        <Note icon={Info} className="mt-6">{p.name} is read by the separate collector, not by this server. It picks up new connections by itself. Until it runs, this one shows “First read to come”.</Note></>)}
    </Dialog>
  );
}
export function EditConnection({ c, onClose }: { c: ConnectionFull; onClose: () => void }) {
  const p = useNames().of(c.platform), { d, put, prefix } = useDraft(c), save = useAct(() => { const { scope_id: _, ...rest } = body(p, d, prefix); void _; return api.patch(`/connections/${c.id}`, rest); }, { done: "Saved", then: onClose });
  if (!p) return null;
  return <Dialog open side onClose={onClose} title={`Edit ${c.display_name}`} footer={<><Button onClick={onClose}>Cancel</Button><Button look="primary" type="submit" form="edit-connection" busy={save.isPending}>Save</Button></>}><form id="edit-connection" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}><Fields p={p} d={d} put={put} prefix={prefix} old /></form></Dialog>;
}
export function Approvals({ c, can }: { c: ConnectionFull; can: boolean }) {
  const save = useAct((v: Record<string, number>) => api.patch(`/connections/${c.id}`, { required_approvals: v }), { done: "Saved" });
  return <ul className="divide-y">{([["low", "Low risk", "Easy to undo"], ["medium", "Some risk", "Something could have to be restarted"], ["high", "High risk", "Something can stop working"]] as const).map(([k, l, about]) => <li key={k} className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0"><div className="min-w-0 flex-1"><p className="font-medium">{l}</p><p className="text-sm text-ink-2">{about}</p></div>{can ? <Segmented label={`Approvals for ${l.toLowerCase()}`} value={String(c.required_approvals[k])} onChange={(v) => save.mutate({ ...c.required_approvals, [k]: Number(v) })} items={["1", "2", "3"].map((x) => ({ key: x, label: x }))} /> : <span className="num">{c.required_approvals[k]}</span>}</li>)}</ul>;
}
