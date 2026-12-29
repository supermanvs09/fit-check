"use client";
import Link from "next/link";
import { useNames } from "@/lib/hooks";
import type { Odd } from "@/lib/types";
import { kindOf } from "./anomaly";
import { PlatformTile } from "./brand";
import { Severity } from "./labels";

/** The ways in which an identity did not fit, in a few words. */
export const inWords = (kinds: string[]) => kinds.map(kindOf).map((k, i) => (i ? k.replace(/^./, (c) => c.toLowerCase()) : k)).join(", ");
/** Identities that did something unusual, one row each. */
export function OddRows({ rows, action }: { rows: Odd[]; action?: (id: string) => React.ReactNode }) {
  const n = useNames();
  return (
    <ul className="divide-y border-t">{rows.map((a) => (
      <li key={a.principal_id} className="flex flex-wrap items-center gap-x-4 gap-y-2.5 px-5 py-3.5"><PlatformTile name={a.platform} type={a.type} />
        <div className="min-w-0 flex-1 basis-52 max-sm:basis-[calc(100%-52px)]"><p className="truncate"><Link href={`/genome?show=unusual&who=${a.principal_id}`} className="font-medium hover:underline">{a.name}</Link>{a.type && <span className="ml-2 text-sm text-ink-3">{n.type(a.type)}</span>}</p><p className="truncate text-sm text-ink-2" title={inWords(a.kinds)}>{inWords(a.kinds)}</p></div>
        <Severity value={a.severity} className="w-24 max-sm:w-auto max-sm:flex-1 max-sm:pl-[52px]" />{action?.(a.principal_id)}
      </li>))}</ul>
  );
}
