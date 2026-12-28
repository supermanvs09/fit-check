"use client";
import { ShieldCheck } from "lucide-react";
import Link from "next/link";
import { human, plural } from "@/lib/format";
import { useCan, useNames } from "@/lib/hooks";
import type { Anomaly } from "@/lib/types";
import { AnomalyList, ODD_KINDS } from "@/components/anomaly";
import { PlatformTile } from "@/components/brand";
import { Severity, SEVS } from "@/components/labels";
import { FilterBar, useList } from "@/components/lists";
import { byWho, worst } from "@/components/odd";
import { Empty, LinkButton, Load, Page, Pager, Panel } from "@/components/ui";

/** What does not fit, by identity: one stolen key does five odd things, and that is one story, not five. */
export default function Unusual() {
  const n = useNames(), can = useCan()("write"), list = useList<Anomaly, { new: number; suspicious: number; expected: number }>("/anomalies", { fixed: { status: "new" }, tally: (c) => ({ state: { "": c.new, suspicious: c.suspicious, expected: c.expected } }), fields: [{ key: "state", param: "status", label: "Status", first: "To look at", options: [["suspicious", "Suspicious"], ["expected", "Expected"]] }, { many: true, key: "kind", label: "Kind", options: ODD_KINDS }, { many: true, key: "severity", label: "Severity", options: SEVS.map((s) => [s, human(s)]) }] });
  return (
    <Page wide back={{ href: "/genome", label: "Genome" }} title="Unusual behaviour" about="What an identity did that does not fit its genome. Say it was expected and it is learned, or look into it.">
      <FilterBar list={list} placeholder="Identity or action" />
      <Load q={list.q}>{(d) => {
        if (!d.data.length) return <Panel><Empty icon={ShieldCheck} title={list.filtered ? "Nothing matches" : "Nothing unusual"} action={!list.filtered && <LinkButton href="/genome">See the genomes</LinkButton>}>{list.filtered ? "Try fewer filters." : "Every identity behaves as it did before."}</Empty></Panel>;
        return (
          <>
            <div className="grid grid-cols-[minmax(0,1fr)] gap-4">{byWho(d.data).map((items) => { const a = items[0]; return (
              <section key={a.principal_id} className="rounded-lg border bg-surface">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b px-5 py-4">
                  <PlatformTile name={a.platform} type={a.type} className="size-10" />
                  <div className="min-w-0 flex-1 basis-48"><h2 className="truncate text-md font-medium"><Link href={`/genome/${a.principal_id}`} className="hover:underline">{a.principal_name ?? "One identity"}</Link></h2><p className="truncate text-sm text-ink-2">{a.type ? `${n.type(a.type)}, ` : ""}{plural(items.length, "thing")} that {items.length === 1 ? "does" : "do"} not fit</p></div>
                  {items.length > 1 && <Severity value={worst(items)} className="mr-2" />}
                  <span className="flex gap-2"><LinkButton size="sm" look="quiet" href={`/genome/${a.principal_id}`}>Genome</LinkButton>{can && <LinkButton size="sm" href={`/investigations?new=${a.principal_id}`}>Investigate</LinkButton>}</span>
                </div>
                <div className="px-5 py-4"><AnomalyList items={items} /></div>
              </section>); })}
            </div>
            <Pager at={d.pagination} onChange={(p) => list.set({ page: p > 1 ? String(p) : "" })} className="mt-4 rounded-lg border" />
          </>
        );
      }}</Load>
    </Page>
  );
}
