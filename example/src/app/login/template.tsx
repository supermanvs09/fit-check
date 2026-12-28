"use client";
import { useState } from "react";
import { Avatar } from "@/components/ui";
import { api } from "@/lib/api";

const PEOPLE = [["Elena Rossi", "elena.rossi@aster.example", "Administrator"], ["Priya Nair", "priya.nair@aster.example", "Operator"], ["Aisha Khan", "aisha.khan@aster.example", "Analyst"], ["Daniel Osei", "daniel.osei@aster.example", "Viewer"]];
/** Only in the example: anybody can come in as one of these made-up people, and no password is asked for. */
export default function Template({ children }: { children: React.ReactNode }) {
  const [busy, setBusy] = useState("");
  const enter = async (email: string) => { setBusy(email); try { await api.open("POST", "/login", { email }); location.assign("/home"); } catch { setBusy(""); } };
  return (
    <>
      <div className="lg:[&_.door]:min-h-[calc(100dvh-5.375rem)]">{children}</div>
      <aside aria-label="Example" className="border-t bg-surface px-4 py-5 lg:sticky lg:bottom-0 lg:z-20 lg:py-3">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 lg:flex-row lg:items-center lg:gap-6">
          <p className="shrink-0"><span className="font-medium">This is an example.</span> <span className="text-ink-2">Made-up company, nothing leaves this browser. Enter as:</span></p>
          <ul className="grid flex-1 grid-cols-1 gap-2 min-[420px]:grid-cols-2 lg:grid-cols-4">{PEOPLE.map(([name, email, role]) => (
            <li key={email}><button type="button" disabled={Boolean(busy)} aria-busy={busy === email} onClick={() => void enter(email)} className="lift item flex w-full items-center gap-2.5 rounded-lg border bg-surface px-3 py-2 text-left hover:bg-soft disabled:opacity-60">
              <Avatar name={name} className="size-8 shrink-0" />
              <span className="min-w-0"><span className="block truncate font-medium">{name}</span><span className="block truncate text-sm text-ink-2">{role}</span></span>
            </button></li>
          ))}</ul>
        </div>
      </aside>
    </>
  );
}
