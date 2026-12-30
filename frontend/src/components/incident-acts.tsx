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
/** It was no attack. It leaves the open list, in the tables of the engine nothing changes. */
export function FalsePositive({ id, left, onClose }: { id: string; left: number; onClose: () => void }) {
  const [note, setNote] = useState(""), save = useAct(() => api.post("/incidents/actions", { ids: [id], action: "false_positive", note }), { done: "Marked as a false positive", then: onClose });
  return <Dialog open onClose={onClose} title="This was no attack" about="It leaves the open list and stands under resolved, marked as a false positive. You can open it again." footer={<><Button onClick={onClose}>Cancel</Button><Button look="primary" busy={save.isPending} disabled={!note.trim()} onClick={() => save.mutate()}>Mark as false positive</Button></>}><Field label="Why it was no attack" help={left ? `${plural(left, "mitigation stays", "mitigations stay")} undone. What was done already is not taken back.` : "What was done already is not taken back."}><Textarea rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Test of the red team, announced for this night." /></Field></Dialog>;
}
/** A step the threat detection did not do: carried out by a person, or not needed. */
export function Handled({ id, m, needless, onClose }: { id: string; m: Mitigation; needless: boolean; onClose: () => void }) {
  const [note, setNote] = useState(""), save = useAct(() => api.post(`/incidents/${id}/steps/${encodeURIComponent(m.id)}`, { done: true, not_required: needless, note }), { done: needless ? "Marked as not required" : "Marked as done", then: onClose });
  return <Dialog open onClose={onClose} title={needless ? "Not required" : "Done by hand"} about={`${m.name}${m.target ? `: ${m.target}` : ""}`} footer={<><Button onClick={onClose}>Cancel</Button><Button look="primary" busy={save.isPending} disabled={!note.trim()} onClick={() => save.mutate()}>{needless ? "Mark as not required" : "Mark as done"}</Button></>}><Field label={needless ? "Why it is not required" : "What was done, and where"} help={needless ? "The incident can be resolved without it. Your name and the reason are kept." : "Nothing is changed on the platform from here. This says that a person did it."}><Textarea rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} placeholder={needless ? "The machine was already taken out of service." : "Disabled in the directory at 16:20, sessions ended."} /></Field></Dialog>;
}
