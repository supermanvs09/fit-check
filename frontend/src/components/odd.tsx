"use client";
import Link from "next/link";
import { useNames } from "@/lib/hooks";
import type { Anomaly } from "@/lib/types";
import { bare } from "./anomaly";
import { PlatformTile } from "./brand";
import { Severity, SEVS } from "./labels";

/** Several odd things done by one identity are one story: they are kept together, in the order they came. */
export function byWho(all: Anomaly[], without = new Set<string>()) {
  const by = new Map<string, Anomaly[]>();
  for (const a of all) if (!without.has(a.principal_id)) by.set(a.principal_id, [...(by.get(a.principal_id) ?? []), a]);
  return [...by.values()];
}
export const worst = (items: Anomaly[]) => SEVS.find((s) => items.some((a) => a.severity === s)) ?? "low";
/** Identities that did something unusual, one row each. */
export function OddRows({ groups, action }: { groups: Anomaly[][]; action?: (id: string) => React.ReactNode }) {
  const n = useNames();
  return (
    <ul className="divide-y border-t">{groups.map((items) => { const a = items[0], what = [...new Set(items.map((x) => bare(x).replace(/^./, (c) => c.toLowerCase())))]; return (
      <li key={a.principal_id} className="flex flex-wrap items-center gap-x-4 gap-y-2.5 px-5 py-3.5"><PlatformTile name={a.platform} type={a.type} />
        <div className="min-w-0 flex-1 basis-52 max-sm:basis-[calc(100%-52px)]"><p className="truncate"><Link href={`/genome/${a.principal_id}`} className="font-medium hover:underline">{a.principal_name}</Link>{a.type && <span className="ml-2 text-sm text-ink-3">{n.type(a.type)}</span>}</p><p className="truncate text-sm text-ink-2" title={what.join(", ")}>{what.join(", ")}</p></div>
        <Severity value={worst(items)} className="w-24 max-sm:w-auto max-sm:flex-1 max-sm:pl-[52px]" />{action?.(a.principal_id)}
      </li>); })}</ul>
  );
}
