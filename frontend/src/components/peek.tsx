"use client";
import { ArrowSquareOutIcon, DotsThreeVerticalIcon } from "@phosphor-icons/react";
import { Copy, Users, Waypoints } from "lucide-react";
import { useState } from "react";
import { copyText, useCan, useGet } from "@/lib/hooks";
import type { Rec } from "@/lib/types";
import { Said } from "./finding";
import { Face, TypeTag } from "./labels";
import { OwnerDialog } from "./lists";
import { CallList, Checks, Facts, Links } from "./record";
import { Dialog, IconButton, LinkButton, Loading, Menu, Problem, Tabs } from "./ui";

/** One thing at a glance, from any list. The full page stays one click away. */
export function RecordDrawer({ id, name, onClose }: { id: string; name: string; onClose: () => void }) {
  const q = useGet<Rec>(`/records/${id}`, undefined, { keep: false }), r = q.data, [pick, setTab] = useState(""), [owner, setOwner] = useState(false), can = useCan();
  const failing = r?.checks.filter((c) => c.status === "fail").length ?? 0, tab = pick || (r?.checks.length ? "checks" : "links"), person = r?.head.identity_class === "human";
  return (
    <>
      <Dialog open side onClose={onClose} title={<span className="flex items-center gap-3.5">{r && <Face platform={r.platform} type={r.head.type} person={person} name={r.name} className="size-11" />}<span className="min-w-0 break-words">{r?.name ?? name}</span></span>} about={r && <TypeTag type={r.head.type} platform={r.platform} />}
        tools={<><LinkButton size="sm" look="quiet" href={`/records/${id}`}><ArrowSquareOutIcon />Open full page</LinkButton>{r && <Menu trigger={<IconButton label="More"><DotsThreeVerticalIcon weight="bold" className="!size-5" /></IconButton>} items={[...(can("write") && r.kind !== "group" ? [{ label: "Set the owner", icon: <Users />, onSelect: () => setOwner(true) }] : []), { label: "Show in the access graph", icon: <Waypoints />, href: `/graph?focus=${id}` }, { label: "Copy its id", icon: <Copy />, onSelect: () => copyText(String(r.head.native_id ?? r.id), "Id copied") }]} />}</>}>
        {q.error ? <Problem error={q.error} retry={() => q.refetch()} className="mx-0" /> : !r ? <Loading rows={7} className="p-0" /> : (
          <>
            <Facts r={r} className="gap-y-5 sm:grid-cols-[11rem_1fr]" />
            {r.posture && r.posture.checks_failed > 0 && <Said>{r.posture.why_this_score}</Said>}
            <Tabs label="More" value={tab} onChange={setTab} className="-mx-4 mt-8 px-4 sm:-mx-7 sm:px-7" items={[...(r.checks.length ? [{ key: "checks", label: "To fix", count: failing }] : []), { key: "links", label: "Access", count: r.counts.uses + r.counts.used_by }, ...(r.kind === "principal" ? [{ key: "calls", label: "Activity" }] : [])]} />
            <div className="mt-5">{tab === "checks" && <Checks items={r.checks} compact />}{tab === "links" && <Links id={id} compact />}{tab === "calls" && <CallList id={id} compact />}</div>
          </>
        )}
      </Dialog>
      {r && <OwnerDialog ids={[id]} now={{ team: r.head.owner_team, contact: r.head.owner_contact }} open={owner} onClose={() => setOwner(false)} />}
    </>
  );
}
