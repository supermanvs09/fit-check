"use client";
import { ShieldCheck } from "lucide-react";
import { useState } from "react";
import { api } from "@/lib/api";
import { useAct } from "@/lib/hooks";
import { Button, Dialog, Empty, Field, Page, Panel, Textarea } from "./ui";

export type Do = "real" | "false_alarm" | "accepted" | "fixed" | "undecided";
const DONE: Record<Do, string> = { real: "Confirmed as a real secret", false_alarm: "Marked as a false alarm", accepted: "Risk accepted", fixed: "Marked as fixed", undecided: "Back to review" };
/** What to do about secrets in source code. Putting one aside needs a reason, so that nobody has to look at it again. */
export function Decide({ ids, action, onClose }: { ids: string[]; action: Do; onClose: (done?: boolean) => void }) {
  const must = action === "accepted" || action === "false_alarm", [note, setNote] = useState(""), save = useAct(() => api.post("/exposure/actions", { ids, action, note }), { done: DONE[action], then: () => onClose(true) }), n = ids.length > 1 ? `${ids.length} secrets` : "This secret";
  const W: Record<Do, [string, string, string]> = { real: [`${n} ${ids.length > 1 ? "are" : "is"} real`, "It stays on the list, and the credential keeps losing points until it is replaced.", "Confirm"], false_alarm: ["Not a secret", "It is not reported again.", "Mark as a false alarm"], accepted: ["Accept the risk", "It is put aside with your reason.", "Accept the risk"], fixed: [`${n} ${ids.length > 1 ? "are" : "is"} replaced`, "Say so only after the old secret was revoked. Taking it out of the code is not enough, because the history keeps it.", "Mark as fixed"], undecided: ["Look at it again", "It goes back to the list of secrets to look at.", "Back to review"] };
  return <Dialog open onClose={() => onClose()} title={W[action][0]} about={W[action][1]} footer={<><Button onClick={() => onClose()}>Cancel</Button><Button look="primary" busy={save.isPending} disabled={must && !note.trim()} onClick={() => save.mutate()}>{W[action][2]}</Button></>}><Field label={must ? "Why" : "Note"} optional={!must}><Textarea rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></Field></Dialog>;
}
/** For who may not see it. */
export const Closed = () => <Page title="Credential exposure"><Panel><Empty title="Only administrators see this" icon={ShieldCheck}>This list says where working secrets are, so it stays with the people who can revoke them.</Empty></Panel></Page>;
