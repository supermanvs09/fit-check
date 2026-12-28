"use client";
import { CheckIcon, CrownIcon, EyeIcon, MagnifyingGlassIcon, StampIcon, type Icon } from "@phosphor-icons/react";
import Link from "next/link";
import { Fragment } from "react";
import { cn } from "@/lib/cn";
import { plural } from "@/lib/format";
import { useCan, useGet, useMe } from "@/lib/hooks";
import { ROLE } from "@/components/labels";
import { Badge, Page, Panel, Table, Tile } from "@/components/ui";

const ALL = ["admin", "operator", "analyst", "viewer"], ROLES: [string, Icon, number][] = [["admin", CrownIcon, 300], ["operator", StampIcon, 262], ["analyst", MagnifyingGlassIcon, 185], ["viewer", EyeIcon, 232]];
const MAY: [string, [what: string, about: string, who: string[]][]][] = [
  ["Look", [["See every page", "Except the secrets that were found in code", ALL], ["Download reports and tables", "PDF, Excel and CSV", ALL], ["See the audit log of everybody", "Others see what they did themselves", ["admin", "operator"]], ["See exposed secrets", "Where they were found, never their value", ["admin"]]]],
  ["Work", [["Work on findings, alerts, fixes and investigations", "Assign, accept a risk, write a fix", ["admin", "analyst"]], ["Start assessments and reads", "Otherwise they run on their own", ["admin", "analyst"]]]],
  ["Decide", [["Approve fixes of others", "Nobody can approve their own", ["admin", "operator"]], ["Switch guardrails on and off, trust accounts", "Each with a reason in the audit log", ["admin", "operator"]]]],
  ["Set up", [["Connect platforms", "And switch one-click fixes on", ["admin"]], ["Add people and set roles", "And ask everybody for a second step", ["admin"]]]],
];
export default function Access() {
  const me = useMe().data!, can = useCan(), count = useGet<{ counts: { roles?: Record<string, number> } }>(can("users") && !me.workspace.example ? "/users" : null, { page_size: 1 }).data?.counts.roles;
  return (
    <Page wide title="Roles" about="Each person has one role. The server asks for it on every step, not only this page.">
      <ul className="mb-5 grid gap-3 sm:grid-cols-2 2xl:grid-cols-4">{ROLES.map(([r, icon, hue]) => <li key={r} className="flex gap-3.5 rounded-lg border bg-surface p-5"><Tile icon={icon} hue={hue} className="size-10" /><div className="min-w-0"><h2 className="flex flex-wrap items-center gap-2 text-md">{ROLE[r][0]}{r === me.user.role && <Badge tone="brand">Yours</Badge>}</h2><p className="mt-1 text-ink-2">{ROLE[r][1]}</p>{count && <Link href={`/users?role=${r}`} className="mt-2 inline-block text-sm font-medium text-brand-ink hover:underline">{count[r] ? plural(count[r], "person", "people") : "Nobody"}</Link>}</div></li>)}</ul>
      <Panel body="p-0"><Table keep label="What each role may do" head={["", ...ALL.map((r) => ({ label: ROLE[r][0], className: "text-center" }))]}>{MAY.map(([group, rows]) => (
        <Fragment key={group}><tr className="bg-soft"><th scope="colgroup" colSpan={5} className="px-5 py-2 text-left text-sm font-medium text-ink-2">{group}</th></tr>
          {rows.map(([what, about, who]) => <tr key={what}><td><span className="block font-medium">{what}</span><span className="block text-sm text-ink-2 max-sm:hidden">{about}</span></td>{ALL.map((r) => <td key={r} className={cn("text-center", r === me.user.role && "bg-brand-soft/40")}>{who.includes(r) ? <><CheckIcon aria-hidden weight="bold" className="mx-auto size-4 text-good" /><span className="sr-only">Yes</span></> : <span className="text-ink-3"><span aria-hidden>–</span><span className="sr-only">No</span></span>}</td>)}</tr>)}</Fragment>))}</Table></Panel>
    </Page>
  );
}
