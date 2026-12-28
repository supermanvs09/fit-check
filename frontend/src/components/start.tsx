"use client";
import { FingerprintIcon, PlugsConnectedIcon, WrenchIcon } from "@phosphor-icons/react";
import { useCan, useNames } from "@/lib/hooks";
import { PlatformTile } from "./brand";
import { LinkButton, Page, Panel, Tile } from "./ui";

const STEPS = [[PlugsConnectedIcon, "Connect a platform", "A read-only account is enough. This product never changes anything on your platforms."], [FingerprintIcon, "See every identity", "Service accounts, roles, applications, tokens and what they can reach, a few minutes later."], [WrenchIcon, "Fix what matters most", "Each finding comes with the steps to fix it. The next read proves that it worked."]] as const;
/** An empty workspace: what to do first, and which platforms can be read. */
export function Start({ title }: { title: string }) {
  const n = useNames(), can = useCan()("integrations");
  return (
    <Page wide title={title} about="Your workspace is ready. Connect the first platform to fill it.">
      <div className="grid gap-4 lg:grid-cols-3">{STEPS.map(([Icon, head, text], i) => <Panel key={head} body="p-6"><Tile icon={Icon} className="size-11" /><h2 className="mt-4 text-lg">{i + 1}. {head}</h2><p className="mt-1 text-ink-2">{text}</p></Panel>)}</div>
      <Panel className="mt-4" title="Platforms you can connect" about={can ? undefined : "An administrator can connect them."}>
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{(n.meta?.platforms ?? []).map((p) => <li key={p.key} className="flex items-start gap-3.5 rounded-md border px-4 py-3.5 transition-colors hover:border-line-strong"><PlatformTile name={p.key} className="size-10" /><div className="min-w-0 flex-1"><p className="font-medium">{p.name}</p><p className="text-sm text-ink-2">{p.about}</p></div>{can && <LinkButton size="sm" href={`/integrations?add=${p.key}`}>Connect</LinkButton>}</li>)}</ul>
      </Panel>
    </Page>
  );
}
