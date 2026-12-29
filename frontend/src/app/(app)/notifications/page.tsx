"use client";
import { CircleCheck } from "lucide-react";
import Link from "next/link";
import { plural } from "@/lib/format";
import { useCan, useHome } from "@/lib/hooks";
import type { Home } from "@/lib/types";
import { Tasks, TODO, todoLink, useMine } from "@/components/todo";
import { Count, Empty, LinkButton, Load, Loading, Page, Panel } from "@/components/ui";
import { usePerson } from "@/components/labels";

/** The list above is the most urgent part. These open each whole list. */
function All({ h }: { h: Home }) {
  const w = h.waiting, can = useCan(), all = ([[w.alerts, "alert", "alerts", "/notifications/alerts"], [w.plans_review, "fix to approve", "fixes to approve", "/approvals"], [w.plans_apply, "fix to carry out", "fixes to carry out", "/plans?status=approved"], [w.anomalies, "unusual thing", "unusual things", "/genome?show=unusual"], [can("exposure") ? w.leaks : 0, "exposed secret", "exposed secrets", "/exposure"]] as const).filter(([n]) => n > 0);
  return <p className="flex flex-wrap items-center gap-x-5 gap-y-1.5 border-t px-5 py-3.5 text-sm text-ink-2">Everything: {all.map(([n, one, many, to]) => <Link key={to} href={to} className="font-medium text-ink hover:underline">{plural(n, one, many)}</Link>)}</p>;
}
/** What was given to this person, and below it what the whole team still has to decide. */
export default function ForYou() {
  const q = useHome(), mine = useMine(), can = useCan(), person = usePerson();
  return (
    <Page wide title="Notifications" about="What was given to you by name, and what the team still has to decide.">
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
        <Panel title={<span className="flex items-center gap-2.5">Assigned to you{mine.total > 0 && <Count n={mine.total} on />}</span>} body="p-0" actions={mine.count.findings > 10 && <LinkButton size="sm" look="quiet" href="/findings?mine=me">All findings</LinkButton>}>
          {!mine.ready ? <Loading rows={3} /> : mine.tasks.length ? <div className="border-t"><Tasks label="Assigned to you" items={mine.tasks} /></div> : (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 pb-5 pt-1"><span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-md bg-good-soft text-good-ink"><CircleCheck className="size-5" /></span>
              <div className="min-w-0 flex-1 basis-64"><p className="font-medium">Nothing is assigned to you</p><p className="text-sm text-ink-2">{can("write") ? "A finding, alert or fix that somebody gives to you shows up here. Until then you can pick one yourself." : "You can follow everything here. The people who can make changes do the work."}</p></div>
              {can("write") && <LinkButton href="/findings?severity=critical">Pick a critical finding</LinkButton>}
            </div>
          )}
        </Panel>
        <Load q={q}>{(h) => (
          <Panel title={<span className="flex items-center gap-2.5">For the team to decide{h.todo.length > 0 && <Count n={h.waiting.alerts + h.waiting.plans_review + h.waiting.plans_apply + h.waiting.anomalies + h.waiting.leaks} />}</span>} about="The most urgent first. Whoever decides takes it off this list for everybody." body="p-0">
            {h.todo.length ? <div className="border-t"><Tasks label="For the team to decide" items={h.todo.map((t) => ({ key: t.kind + t.id, to: todoLink(t), what: TODO[t.kind], title: t.title, line: (t.detail ?? "").replace(/\S+@\S+/, person), severity: t.severity, platform: t.platform, type: t.type, at: t.at }))} /><All h={h} /></div> : <Empty icon={CircleCheck} title="Everything is decided" className="py-8">New alerts, fixes to approve and unusual behaviour show up here.</Empty>}
          </Panel>)}
        </Load>
      </div>
    </Page>
  );
}
