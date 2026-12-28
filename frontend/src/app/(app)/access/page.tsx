"use client";
import { Check } from "lucide-react";
import { ROLE } from "@/components/labels";
import { useMe } from "@/lib/hooks";
import { Badge, Page, Panel, Table } from "@/components/ui";

const MAY: [string, string, string[]][] = [["See every page", "read", ["admin", "operator", "analyst", "viewer"]], ["Download reports and tables", "export", ["admin", "operator", "analyst", "viewer"]], ["Work on findings, alerts, fixes and investigations", "write", ["admin", "analyst"]], ["Start assessments and reads", "operate", ["admin", "analyst"]], ["Approve fixes of others", "approve", ["admin", "operator"]], ["Switch controls on and off, trust accounts", "policies", ["admin", "operator"]], ["See the audit log of everybody", "audit", ["admin", "operator"]], ["Connect platforms", "integrations", ["admin"]], ["See exposed secrets", "exposure", ["admin"]], ["Add people and set roles", "users", ["admin"]]];
const ROLES = ["admin", "operator", "analyst", "viewer"];
export default function Access() {
  const mine = useMe().data?.user.role;
  return (
    <Page wide title="What roles may do" about="Each person has one role. The server asks for it on every step, not only this page.">
      <ul className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{ROLES.map((r) => <li key={r} className="rounded-lg border bg-surface p-5"><h2 className="flex items-center gap-2 text-md">{ROLE[r][0]}{r === mine && <Badge tone="brand">Yours</Badge>}</h2><p className="mt-1 text-sm text-ink-2">{ROLE[r][1]}</p></li>)}</ul>
      <Panel body="p-0"><Table keep label="What each role may do" head={["", ...ROLES.map((r) => ({ label: ROLE[r][0], className: "text-center" }))]}>{MAY.map(([what, k, who]) => <tr key={k}><td>{what}</td>{ROLES.map((r) => <td key={r} className="text-center">{who.includes(r) ? <><Check aria-hidden className="mx-auto size-4.5 text-good" /><span className="sr-only">Yes</span></> : <span className="text-ink-3"><span aria-hidden>–</span><span className="sr-only">No</span></span>}</td>)}</tr>)}</Table></Panel>
    </Page>
  );
}
