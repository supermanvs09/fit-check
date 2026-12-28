"use client";
import { CopyIcon, FlaskIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { api } from "@/lib/api";
import { date } from "@/lib/format";
import { copyText, useAct, useCan, useGet, useMe } from "@/lib/hooks";
import type { Workspace } from "@/lib/types";
import { Line, Lines, Section } from "@/components/setting";
import { Button, Field, IconButton, Input, Load, Note, Page } from "@/components/ui";

export default function General() {
  const q = useGet<Workspace>("/workspace");
  return <Page title="General" about="What this workspace is called, and what tells it apart from others."><Load q={q}>{(w) => <View w={w} />}</Load></Page>;
}
function View({ w }: { w: Workspace }) {
  const me = useMe(), may = useCan()("users") && !w.example, [name, setName] = useState(w.name), on = name.trim() !== w.name && name.trim() !== "";
  const save = useAct(() => api.patch("/workspace", { name: name.trim() }), { done: "Saved. Everybody sees the new name.", then: () => { void me.refetch(); } });
  return (
    <>
      {w.example && <Note icon={FlaskIcon} className="mb-5">This is the example company. Its settings can be read, not changed.</Note>}
      <Section title="Name" about="Shown at the top of reports and when somebody chooses between workspaces.">
        <form className="rounded-lg border bg-surface" onSubmit={(e) => { e.preventDefault(); if (on) save.mutate(); }}>
          <div className="p-5"><Field label="Name of the workspace" help={may ? undefined : w.example ? undefined : "An administrator can change it."}><Input required maxLength={100} disabled={!may} value={name} onChange={(e) => setName(e.target.value)} className="max-w-md" /></Field></div>
          {may && <div className="flex items-center justify-end gap-2 border-t px-5 py-3">{on && <Button onClick={() => setName(w.name)}>Discard</Button>}<Button type="submit" look="primary" busy={save.isPending} disabled={!on}>Save</Button></div>}
        </form>
      </Section>
      <Section title="Identifiers" about="They never change. The people who run the server and support ask for them.">
        <Lines>{([["Name for signing in", "Part of addresses and of the names of variables on the server", w.slug], ["Workspace ID", "In every request and in the audit log", w.id]] as const).map(([l, a, v]) => <Line key={l} name={l} about={a}><code className="text-sm">{v}</code><IconButton label={`Copy ${l.toLowerCase()}`} onClick={() => copyText(v)} className="size-8 [&_svg]:size-4"><CopyIcon /></IconButton></Line>)}<Line name="Since" about="The day this workspace was made">{date(w.created_at)}</Line></Lines>
      </Section>
    </>
  );
}
