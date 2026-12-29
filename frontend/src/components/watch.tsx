"use client";
import { AlertTriangle } from "lucide-react";
import { ago, dateTime } from "@/lib/format";
import { useGet } from "@/lib/hooks";
import type { Watch } from "@/lib/types";
import { Note } from "./ui";

/** What the NHI monitor stored. Nothing where it does not run. */
export const useWatch = (days = 30) => useGet<Watch>("/monitor", { days }, { every: 60_000 });
/** Says so when the monitor stands still, because then nothing new is found and an empty list means nothing. */
export function Fresh() {
  const late = useWatch().data?.connections.filter((c) => !c.running) ?? [];
  return late.length > 0 && <Note tone="wait" icon={AlertTriangle} className="mb-4">{late.map((c) => <p key={c.id}>The monitor for {c.name} is not running. It last checked <time dateTime={c.checked_at} title={dateTime(c.checked_at)}>{ago(c.checked_at)}</time>, so what happened since is missing here.</p>)}</Note>;
}
