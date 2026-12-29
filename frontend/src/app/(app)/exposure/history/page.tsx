"use client";
import { Closed } from "@/components/leak";
import { About, Leaks } from "@/components/leaks";
import { Page } from "@/components/ui";
import { useCan } from "@/lib/hooks";

export default function History() {
  if (!useCan()("exposure")) return <Closed />;
  return <Page wide title="In the history" about={<About>Taken out of the code, but every older version still shows them. Only a new secret helps.</About>}><Leaks old /></Page>;
}
