"use client";
import { cn } from "@/lib/cn";
import { dateTime, plural } from "@/lib/format";
import { STATUS } from "./labels";
import { Tip } from "./ui";

const COLOR: Record<string, string> = { complete: "bg-[var(--good)]", partial: "bg-[var(--wait)]", failed: "bg-[var(--bad)]" };
/** The last reads of a connection, one mark for each, the newest at the right. The marks tell at a glance whether trouble is new or old. */
export function Reads({ items, big, className }: { items: { id: string; status: string; at: string; note?: string }[]; big?: boolean; className?: string }) {
  if (!items.length) return <span className="text-ink-3">None yet</span>;
  const bad = items.filter((r) => r.status === "failed").length, part = items.filter((r) => r.status === "partial").length;
  const said = `${plural(items.length, "read")}, ${bad || part ? [bad && `${bad} failed`, part && `${part} in part`].filter(Boolean).join(", ") : "all worked"}`;
  const mark = (r: (typeof items)[number], tab?: boolean) => <span key={r.id} {...(tab && { tabIndex: 0, role: "img", "aria-label": `${dateTime(r.at)}: ${STATUS[r.status]?.[0] ?? r.status}` })} className={cn("rounded-[2px]", COLOR[r.status] ?? "bg-line-strong", big ? "h-9 min-w-0 max-w-3 flex-1 transition-opacity hover:opacity-70" : cn("w-[5px]", r.status === "failed" || r.status === "partial" ? "h-5" : "h-5 opacity-80"))} />;
  if (big) return <div className={cn("flex items-center gap-[3px]", className)}>{items.map((r) => <Tip key={r.id} text={<><b className="font-medium">{STATUS[r.status]?.[0] ?? r.status}</b><span className="block opacity-80">{dateTime(r.at)}</span>{r.note && <span className="block opacity-80">{r.note}</span>}</>}>{mark(r, true)}</Tip>)}</div>;
  return <Tip text={`The last ${said}`}><span tabIndex={0} role="img" aria-label={said} className={cn("inline-flex items-center gap-[3px]", className)}>{items.map((r) => mark(r))}</span></Tip>;
}
