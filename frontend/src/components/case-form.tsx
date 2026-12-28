"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { inDays, isoDay } from "@/lib/format";
import { useAct, useDebounced, useGet } from "@/lib/hooks";
import type { Identity, PageOf, Rec } from "@/lib/types";
import { PlatformTile } from "./brand";
import { Button, Dialog, Field, Input, Select, Textarea } from "./ui";

/** Looks up identities by name and keeps the chosen ones. */
export function IdentityPicker({ value, onChange }: { value: { id: string; name: string; platform: string }[]; onChange: (v: { id: string; name: string; platform: string }[]) => void }) {
  const [text, setText] = useState(""), q = useDebounced(text.trim(), 250), hits = useGet<PageOf<Identity>>(q.length > 1 ? "/identities" : null, { search: q, page_size: 6 }).data?.data ?? [];
  return (
    <>
      <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Type a name" />
      {q.length > 1 && <ul className="mt-1.5 rounded-md border p-1">{hits.filter((h) => !value.some((v) => v.id === h.id)).map((h) => <li key={h.id}><button type="button" onClick={() => { onChange([...value, { id: h.id, name: h.display_name, platform: h.platform }]); setText(""); }} className="item flex w-full items-center gap-2.5 rounded-sm px-2 py-1.5 text-left hover:bg-sunken"><PlatformTile name={h.platform} type={h.principal_type} className="size-6 rounded-[6px]" /><span className="truncate">{h.display_name}</span><span className="ml-auto shrink-0 text-sm text-ink-3">{h.connection_name}</span></button></li>)}{!hits.length && <li className="px-2 py-1.5 text-ink-2">Nothing found</li>}</ul>}
      {value.length > 0 && <ul className="mt-2.5 flex flex-wrap gap-2">{value.map((v) => <li key={v.id}><button type="button" onClick={() => onChange(value.filter((x) => x.id !== v.id))} aria-label={`Remove ${v.name}`} className="inline-flex items-center gap-2 rounded-md border bg-surface py-1 pl-1.5 pr-2.5 hover:bg-soft"><PlatformTile name={v.platform} className="size-5 rounded-[5px]" />{v.name}<span aria-hidden className="text-ink-3">×</span></button></li>)}</ul>}
    </>
  );
}
export function CaseDialog({ start, onClose }: { start?: string; onClose: () => void }) {
  const rec = useGet<Rec>(start && start !== "1" ? `/records/${start}` : null).data;
  if (start && start !== "1" && !rec) return null;
  return <CaseForm first={rec ? [{ id: rec.id, name: rec.name, platform: rec.platform }] : []} onClose={onClose} />;
}
function CaseForm({ first, onClose }: { first: { id: string; name: string; platform: string }[]; onClose: () => void }) {
  const router = useRouter(), [who, setWho] = useState(first), [title, setTitle] = useState(first.length ? `What did ${first[0].name} do?` : ""), [sev, setSev] = useState("medium"), [text, setText] = useState(""), [from, setFrom] = useState(inDays(-7)), [to, setTo] = useState(isoDay(new Date()));
  const save = useAct(() => api.post<{ id: string }>("/investigations", { title: title.trim(), severity: sev, summary: text.trim(), principal_ids: who.map((w) => w.id), window_from: new Date(`${from}T00:00:00`).toISOString(), window_to: to >= isoDay(new Date()) ? new Date().toISOString() : new Date(`${to}T23:59:59`).toISOString() }), { done: "Investigation opened", then: (r) => { onClose(); router.push(`/investigations/${r.id}`); } });
  return (
    <Dialog open onClose={onClose} title="Open an investigation" about="Collects alerts, unusual behaviour, changes and calls of the chosen identities into one timeline.">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <Field label="Question"><Input required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Did a key leave the company?" /></Field>
        <Field label="Identities"><IdentityPicker value={who} onChange={setWho} /></Field>
        <div className="grid gap-4 sm:grid-cols-3"><Field label="From"><Input type="date" required max={to} value={from} onChange={(e) => setFrom(e.target.value)} /></Field><Field label="To"><Input type="date" required min={from} max={isoDay(new Date())} value={to} onChange={(e) => setTo(e.target.value)} /></Field><Field label="Severity"><Select value={sev} onChange={(e) => setSev(e.target.value)}><option value="critical">Critical</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></Select></Field></div>
        <Field label="What happened so far" optional><Textarea rows={3} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} /></Field>
        <div className="flex justify-end gap-2"><Button onClick={onClose}>Cancel</Button><Button type="submit" look="primary" busy={save.isPending} disabled={!title.trim() || !who.length}>Open investigation</Button></div>
      </form>
    </Dialog>
  );
}
