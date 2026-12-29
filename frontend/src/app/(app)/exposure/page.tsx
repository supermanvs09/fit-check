"use client";
import { Closed } from "@/components/leak";
import { Leaks } from "@/components/leaks";
import { Page } from "@/components/ui";
import { useCan } from "@/lib/hooks";

export default function Exposure() {
  if (!useCan()("exposure")) return <Closed />;
  return <Page wide title="Credential exposure" about="Keys, tokens and passwords that stand in your source code. Only a covered piece of each is kept, never the secret."><Leaks /></Page>;
}
