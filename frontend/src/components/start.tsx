"use client";
import { ArrowRightIcon, FingerprintIcon, LockKeyIcon, PlugsConnectedIcon, TrashIcon, WrenchIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useCan, useExample, useNames } from "@/lib/hooks";
import { PlatformTile } from "./brand";
import { Thing } from "./labels";
import { Button, Confirm, IconButton, LinkButton, Page, Panel, Rows, type Row } from "./ui";

/** Opens the example company, or makes it first. What is made up stays in a workspace of its own. */
export function TryExample({ look = "plain", text = "Open the example company" }: { look?: "plain" | "primary"; text?: string }) {
  const x = useExample();
  if (!x.loaded || x.inside) return null;
  if (x.state === "preparing") return <Progress done={x.done ?? 0} days={x.days ?? 92} />;
  if (x.state === "ready") return <Button look={look} busy={x.going} onClick={x.open}>{text}<ArrowRightIcon /></Button>;
  return x.can ? <Button look={look} busy={x.making} onClick={x.make}>{x.state === "failed" ? "Try again" : text}<ArrowRightIcon /></Button> : <p className="text-sm text-ink-2">An administrator can open an example company here.</p>;
}
function Progress({ done, days }: { done: number; days: number }) {
  const part = Math.min(100, Math.round((done / Math.max(1, days)) * 100));
  return (
    <div className="w-full" role="status">
      <p className="flex justify-between gap-3"><span className="font-medium">Setting it up</span><span className="num text-ink-2">Day {Math.min(done, days)} of {days}</span></p>
      <span aria-hidden className="mt-2 block h-2 overflow-hidden rounded-full bg-[var(--track)]"><span className="block h-full rounded-full bg-progress transition-[width] duration-700" style={{ width: `${part}%` }} /></span>
      <p className="mt-2 text-sm text-ink-2">Three months of reads and checks are played for real. You can leave this page.</p>
    </div>
  );
}
/** Real objects of real platforms, so that an empty workspace shows what it will hold. Marked as examples, and never counted. */
const LOOKS: [string, string, string, string][] = [["billing-worker", "aws", "aws_lambda", "Lambda function"], ["deploy-bot", "github", "github_app", "GitHub App"], ["payments-api", "kubernetes", "k8s_service_account", "Service account"], ["reporting-sync", "entra", "entra_service_principal", "Service principal"], ["orders database", "postgres", "pg_password", "Password"]];

export function Start({ title }: { title: string }) {
  const n = useNames(), can = useCan()("integrations"), x = useExample(), list = n.meta?.platforms ?? [], [drop, setDrop] = useState(false);
  return (
    <Page wide title={title}>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <section aria-label="Start here" className="flex flex-col rounded-lg border bg-surface p-5 md:p-7">
          <div className="flex items-center gap-3">
            <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-[28%] bg-[#1c1c1c] text-white dark:ring-1 dark:ring-line-strong"><PlugsConnectedIcon weight="fill" className="size-6" /></span>
            <div><p className="text-md font-medium">Start here</p><p className="text-sm text-ink-2">Your workspace is ready</p></div>
          </div>
          <h2 className="mt-6 max-w-[26ch] text-[1.75rem] font-medium leading-[2.25rem] tracking-[-0.018em] text-balance max-md:text-[1.4rem] max-md:leading-[1.8rem]">Connect one platform and see every machine that can sign in.</h2>
          <Rows className="mb-7 mt-6 gap-y-4 sm:grid-cols-[11rem_1fr]" items={[
            ["What you need", "An account that can only read. This product never changes anything on your platforms.", LockKeyIcon],
            ["What you get", "Every role, service account, application, key and token, with its owner and what it can reach.", FingerprintIcon],
            ["What comes next", "A score, and for each problem the steps that fix it. The next read proves that it worked.", WrenchIcon],
          ] as Row[]} />
          <span className="flex-1" />
          <div className="flex flex-wrap items-center gap-2">{can ? <LinkButton look="primary" href="/integrations?add=1">Connect a platform</LinkButton> : <p className="text-ink-2">An administrator connects the platforms.</p>}<LinkButton look="quiet" href="/help">How this works</LinkButton></div>
        </section>
        <Panel title="Look around first" about="A made-up company with 13 connections, in a workspace of its own. Nothing of it mixes with your data." className="flex flex-col" body="flex flex-1 flex-col pt-4">
          <ul aria-label="Some of what is in it" className="space-y-3.5 rounded-lg border bg-soft p-4">{LOOKS.map(([name, platform, type, line]) => <li key={name}><Thing name={name} platform={platform} type={type} line={line} /></li>)}</ul>
          <span className="min-h-5 flex-1" />
          <div className="flex flex-wrap items-center gap-2"><TryExample />{x.state === "ready" && x.can && <IconButton label="Remove the example company" onClick={() => setDrop(true)}><TrashIcon className="!size-[18px]" /></IconButton>}</div>
          {x.state === "failed" && <p className="mt-2 text-sm text-bad-ink">It could not be set up. Nothing of yours was touched.</p>}
        </Panel>
      </div>
      <h2 className="mb-3 mt-8 text-xl">Platforms you can connect</h2>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{list.map((p) => (
        <li key={p.key} className="flex flex-col rounded-lg border bg-surface p-5 transition-colors hover:border-line-strong">
          <div className="flex items-center gap-3.5"><PlatformTile name={p.key} className="size-11" /><h3 className="min-w-0 flex-1 text-md font-medium leading-5">{p.name}</h3>{can && <LinkButton size="sm" href={`/integrations?add=${p.key}`} aria-label={`Connect ${p.name}`}>Connect</LinkButton>}</div>
          <p className="mt-3 text-ink-2">{p.about}</p>
        </li>))}
      </ul>
      <Confirm open={drop} onClose={() => setDrop(false)} busy={x.dropping} danger title="Remove the example company" yes="Remove it" onYes={() => { x.drop(); setDrop(false); }}>Everything in it is deleted, including what people changed while they tried it. You can make a new one at any time.</Confirm>
    </Page>
  );
}
/** What a data page shows before anything is connected: its own kind of rows, waiting, and the two ways to fill them. */
export function NothingYet({ about }: { about: string }) {
  const can = useCan()("integrations"), x = useExample();
  return (
    <section className="rounded-lg border bg-surface">
      <ul aria-hidden className="divide-y border-b opacity-45 grayscale-[0.35]">{LOOKS.slice(0, 4).map(([name, platform, type], i) => <li key={name} className="flex h-16 items-center gap-3 px-5"><PlatformTile name={platform} type={type} /><span className="grid gap-2"><span className="h-2.5 rounded-full bg-active" style={{ width: `${8 + (i % 3) * 2}rem` }} /><span className="h-2 w-20 rounded-full bg-sunken" /></span><span className="ml-auto h-2.5 w-24 rounded-full bg-sunken max-md:hidden" /><span className="h-2.5 w-16 rounded-full bg-sunken max-md:hidden" /></li>)}</ul>
      <div className="mx-auto flex max-w-lg flex-col items-center px-5 py-10 text-center">
        <span aria-hidden className="grid size-11 place-items-center rounded-[28%] bg-[#1c1c1c] text-white dark:ring-1 dark:ring-line-strong"><PlugsConnectedIcon weight="fill" className="size-6" /></span>
        <h2 className="mt-4 text-lg">This fills with your first platform</h2><p className="mt-1 text-ink-2">{about}</p>
        <div className="mt-5 flex w-full flex-wrap items-center justify-center gap-2">{can && x.state !== "preparing" && <LinkButton look="primary" href="/integrations?add=1">Connect a platform</LinkButton>}<TryExample /></div>
      </div>
    </section>
  );
}
