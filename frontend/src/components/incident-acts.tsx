"use client";
import { useState } from "react";
import { api } from "@/lib/api";
import { plural } from "@/lib/format";
import { useAct, useMe } from "@/lib/hooks";
import type { Mitigation } from "@/lib/types";
import { PersonSelect } from "./finding";
import { Button, Dialog, Field, Textarea } from "./ui";

/** Who looks after one or more incidents. */
export function Assign({ ids, now, onClose }: { ids: string[]; now?: string; onClose: (done?: boolean) => void }) {
  const [who, setWho] = useState(now ?? ""), me = useMe().data?.user.email, save = useAct(() => api.post("/incidents/actions", { ids, action: "assign", assigned_to: who }), { done: who ? "Assigned" : "Nobody assigned", then: () => onClose(true) });
  return <Dialog open onClose={() => onClose()} title={ids.length > 1 ? `Assign ${plural(ids.length, "incident")}` : "Assign this incident"} about="One person who follows it to the end." footer={<><Button onClick={() => onClose()}>Cancel</Button><Button look="primary" busy={save.isPending} disabled={ids.length === 1 && who === (now ?? "")} onClick={() => save.mutate()}>{who || !now ? "Assign" : "Take it back"}</Button></>}><Field label="Person"><PersonSelect value={who} onChange={setWho} /></Field>{me && who !== me && <Button size="sm" look="quiet" className="mt-2 -ml-2" onClick={() => setWho(me)}>Take it myself</Button>}</Dialog>;
}
/** Ends an incident. The server refuses while a mitigation is open. */
export function Resolve({ id, onClose, then }: { id: string; onClose: () => void; then?: () => void }) {
  const [note, setNote] = useState(""), save = useAct(() => api.post("/incidents/actions", { ids: [id], action: "resolve", note }), { done: "Resolved", then: () => { onClose(); then?.(); } });
  return <Dialog open onClose={onClose} title="Resolve this incident" about="It leaves the open list. The story and everything you noted stay." footer={<><Button onClick={onClose}>Cancel</Button><Button look="primary" busy={save.isPending} onClick={() => save.mutate()}>Resolve</Button></>}><Field label="What it was" optional help="Kept in the audit log."><Textarea rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></Field></Dialog>;
}
/** A step the threat detection could not or did not do, carried out by a person. */
export function ByHand({ id, m, onClose }: { id: string; m: Mitigation; onClose: () => void }) {
  const [note, setNote] = useState(""), save = useAct(() => api.post(`/incidents/${id}/steps/${encodeURIComponent(m.id)}`, { done: true, note }), { done: "Marked as done", then: onClose });
  return <Dialog open onClose={onClose} title="Done by hand" about={`${m.name}${m.target ? `: ${m.target}` : ""}`} footer={<><Button onClick={onClose}>Cancel</Button><Button look="primary" busy={save.isPending} disabled={!note.trim()} onClick={() => save.mutate()}>Mark as done</Button></>}><Field label="What was done, and where" help="Nothing is changed on the platform from here. This says that a person did it."><Textarea rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Disabled in the directory at 16:20, sessions ended." /></Field></Dialog>;
}
