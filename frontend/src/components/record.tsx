"use client";
import { ArrowsLeftRightIcon, CalendarBlankIcon, CalendarCheckIcon, CertificateIcon, ClockIcon, CrownIcon, EyeIcon, FingerprintIcon, FlagIcon, FolderSimpleIcon, GlobeSimpleIcon, IdentificationBadgeIcon, KeyIcon, LightningIcon, LockKeyIcon, MapPinIcon, PlugsConnectedIcon, SpinnerIcon, UsersIcon, WarningOctagonIcon } from "@phosphor-icons/react";
import { ArrowRight, Check, CircleDashed, Pencil, Plus, ShieldCheck, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { ago, country, date, dateTime, days, human, int, plural, within } from "@/lib/format";
import { useGet, useNames } from "@/lib/hooks";
import type { Binding, Change, Check as CheckRow, Credential, Entitlement, Event, Link as LinkRow, PageOf, Rec } from "@/lib/types";
import { FindingDrawer } from "./finding";
import { PlatformTile } from "./brand";
import { Meter } from "./charts";
import { Face, Owner, Score, Severity, Status, TypeTag } from "./labels";
import { Badge, Button, Empty, Load, Pager, Rows, Table, Tag, Tip, type Row } from "./ui";

/** What a link between two things means, read from the one to the other and back. */
export const RELATION: Record<string, [from: string, to: string]> = { uses_role: ["Runs as", "Runs"], can_assume: ["Can become", "Can be taken on by"], holds_role: ["Holds the role", "Held by"], member_of: ["Is in the group", "Has the member"], owns_credential: ["Signs in with", "Belongs to"], reads_secret: ["Reads the secret", "Read by"], uses_certificate: ["Uses the certificate", "Certificate of"], federates_from: ["Trusts sign-ins from", "Trusted by"], owned_by: ["Belongs to", "Owns"], can_reach: ["Can reach", "Can be reached by"], involved: ["Involves", "Part of"], went_to: ["Signed in to", "Signed in by"], acted_on: ["Changed or read", "Changed or read by"], came_from: ["Used by", "Came from"] };

/** Facts a platform gives about an object, in words people use. */
const FACT: Record<string, string> = { mfa: "Second step at sign-in", console_access: "Can sign in to the console", imds_v2_required: "Metadata needs a token (IMDSv2)", instance_id: "Instance", namespace: "Namespace", automount_token: "Token mounted into every pod", kind: "Runs as", app_id: "Application id", sign_in_audience: "Who can sign in", auth_plugins: "Sign-in required by", network_limited: "Only from known networks", max_session_hours: "Longest session", runtime: "Runtime", password_hash: "Password stored as", policies: "Policies", auto_renew: "Renews by itself", person: "Made by", email: "Email", title: "Job" };
const AUDIENCE: Record<string, string> = { AzureADMyOrg: "This organisation only", AzureADMultipleOrgs: "Any organisation", AzureADandPersonalMicrosoftAccount: "Any organisation or personal account", PersonalMicrosoftAccount: "Personal accounts" };
const fact = (k: string, v: unknown): React.ReactNode => typeof v === "boolean" ? (v ? "Yes" : "No") : Array.isArray(v) ? (v.length ? v.join(", ") : "None") : k === "sign_in_audience" ? AUDIENCE[String(v)] ?? String(v) : k === "max_session_hours" ? plural(Number(v), "hour") : typeof v === "object" && v ? JSON.stringify(v) : String(v ?? "–");
export const STORE: Record<string, string> = { aws_iam: "AWS IAM", aws_secrets_manager: "AWS Secrets Manager", k8s_secret: "Kubernetes secret", entra: "Microsoft Entra ID", okta: "Okta", vault: "HashiCorp Vault", jenkins: "Jenkins credentials store", github: "GitHub", database: "In the database", kong: "Kong" };
export const SENSE: Record<string, [string, number]> = { restricted: ["Restricted", 25], confidential: ["Confidential", 62], internal: ["Internal", 220], public: ["Public", 165] };

/** The properties of a record: thin icon, grey label, value. The same in the drawer and on its page. */
export function recordRows(r: Rec): Row[] {
  const h = r.head as Record<string, never> & Rec["head"], g = <T,>(k: string) => h[k] as T | null | undefined, out: Row[] = [];
  if (r.posture) out.push(["Score", <Score key="s" value={r.posture.score} />, ShieldIcon]);
  if (h.status) out.push(["Status", <span key="st" className="flex flex-wrap gap-1.5"><Status value={g<boolean>("is_enabled") === false ? "disabled" : h.status} />{g<boolean>("is_privileged") && <Badge tone="bad"><CrownIcon aria-hidden />Administrator</Badge>}{g<boolean>("is_exposed") && <Badge tone="bad">Exposed</Badge>}{g<boolean>("is_public") && <Badge tone="bad">Open to the internet</Badge>}</span>, SpinnerIcon]);
  if (g<string>("sensitivity")) out.push(["Sensitivity", <Tag key="se" hue={SENSE[g<string>("sensitivity")!]?.[1]}>{SENSE[g<string>("sensitivity")!]?.[0] ?? human(g<string>("sensitivity"))}</Tag>, FlagIcon]);
  if (r.kind !== "group") out.push(["Owner", <Owner key="o" team={h.owner_team} contact={h.owner_contact} />, UsersIcon]);
  out.push(["Connection", <Link key="c" href={`/integrations/${r.connection.id}`} className="inline-flex items-center gap-2 hover:underline"><PlatformTile name={r.platform} className="size-6 rounded-[6px]" />{r.connection.name}</Link>, PlugsConnectedIcon]);
  if (g<string>("holder_id")) out.push(["Belongs to", <Link key="h" href={`/records/${g<string>("holder_id")}`} className="font-medium hover:underline">{g<string>("holder_name")}</Link>, IdentificationBadgeIcon]);
  if (r.kind === "credential") out.push(["Kept", g<boolean>("is_plaintext") ? <Badge key="p" tone="bad">In plain text</Badge> : STORE[String(h.source)] ?? human(String(h.source ?? "")), LockKeyIcon]);
  if (r.kind === "principal" || r.kind === "credential") out.push(["Last used", h.last_used_at ? <span key="l">{ago(g<string>("last_used_at"))}{g<string>("last_used_from") && <span className="text-ink-2"> from {g<string>("last_used_from")}</span>}</span> : "Never seen in use", LightningIcon]);
  if (r.kind === "credential") out.push(["Expires", h.expires_at ? <span key="e" className={new Date(g<string>("expires_at")!) < new Date() ? "text-bad-ink" : ""}>{date(g<string>("expires_at"))}</span> : "Never", CalendarCheckIcon], ["Rotated", h.last_rotated_at ? ago(g<string>("last_rotated_at")) : "Not since it was made", ArrowsLeftRightIcon]);
  if (g<string>("environment") || g<string>("region")) out.push(["Where", [human(g<string>("environment")), g<string>("region")].filter(Boolean).join(", "), MapPinIcon]);
  if (g<boolean>("is_builtin") !== undefined) out.push(["Made by", h.is_builtin ? "The platform" : "Your organisation", CertificateIcon]);
  if (h.created_at) out.push(["Created", <span key="cr">{date(g<string>("created_at"))}<span className="text-ink-2">, {days((Date.now() - +new Date(g<string>("created_at")!)) / 864e5)} old</span></span>, CalendarBlankIcon]);
  out.push(["First seen here", date(g<string>("first_seen")), EyeIcon]);
  const seen = new Set([String(h.native_id), String(h.path)]);
  if (h.native_id && h.native_id !== r.name) out.push(["Id on the platform", <span key="n" className="break-all">{g<string>("native_id")}</span>, FingerprintIcon]);
  if (h.path && String(h.path) !== String(h.native_id) && String(h.path) !== r.name && seen.size > 1) out.push([r.kind === "access_role" ? "Applies to" : "Path", <span key="pa" className="break-all">{g<string>("path")}</span>, FolderSimpleIcon]);
  if (g<string>("fingerprint")) out.push(["Fingerprint", <Tip key="f" text="Tells two secrets apart without keeping either of them."><span tabIndex={0} className="break-all">{g<string>("fingerprint")}</span></Tip>, KeyIcon]);
  for (const [k, v] of Object.entries(h.facts ?? {})) out.push([FACT[k] ?? human(k), fact(k, v), GlobeSimpleIcon]);
  return out;
}
function ShieldIcon({ className }: { className?: string }) { return <WarningOctagonIcon className={className} />; }

/** Checks of one thing: what fails first, with the way to its fix, and on request what passes too. */
export function Checks({ items, compact }: { items: CheckRow[]; compact?: boolean }) {
  const [open, setOpen] = useState<string | null>(null), [all, setAll] = useState(false), bad = items.filter((c) => c.status === "fail"), rest = items.filter((c) => c.status !== "fail"), n = useNames();
  if (!items.length) return <Empty icon={ShieldCheck} title="Not assessed" className="py-8">No guardrail looks at this kind of thing.</Empty>;
  return (
    <>
      {bad.length === 0 && <p className="flex items-center gap-2 text-good-ink"><Check aria-hidden className="size-4" />Nothing to fix. Every guardrail that applies is met.</p>}
      <ul className="divide-y">
        {bad.map((c, i) => (
          <li key={c.rule_id + i} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3.5 first:pt-0 last:pb-0">
            <div className="min-w-0 flex-1 basis-60">
              <p className="font-medium">{c.name}</p>
              <p className="text-sm text-ink-2">{c.detail}{c.from_id && <> through <Link href={`/records/${c.from_id}`} className="underline">{c.from_name}</Link></>}</p>
            </div>
            <Severity value={c.severity} className="w-24" />
            {!compact && <Tip text="Points it takes off the score"><span tabIndex={0} className="num w-10 text-right text-ink-2">−{Math.round(c.points_lost)}</span></Tip>}
            {c.finding_id ? <Button size="sm" aria-label={`Fix: ${c.name}`} onClick={() => setOpen(c.finding_id)}>Fix</Button> : <span className="w-10" />}
          </li>
        ))}
      </ul>
      {rest.length > 0 && <Button size="sm" look="quiet" className="-ml-2 mt-4" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Hide the others" : `Show ${rest.length} more that ${rest.length === 1 ? "is" : "are"} fine`}</Button>}
      {all && <ul className="mt-3 space-y-2.5">{rest.map((c, i) => <li key={c.rule_id + i} className="flex items-start gap-2.5 text-ink-2">{c.status === "pass" ? <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-good" /> : c.status === "accepted" ? <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0" /> : <CircleDashed aria-hidden className="mt-0.5 size-4 shrink-0" />}<span className="min-w-0">{c.check}<span className="text-ink-3">{c.status === "accepted" ? ", risk accepted" : c.status === "no_data" ? ", not known yet" : `, ${n.pillar(c.pillar).toLowerCase()}`}</span></span></li>)}</ul>}
      {open && <FindingDrawer id={open} onClose={() => setOpen(null)} />}
    </>
  );
}

/** What this is connected to, both ways. */
export function Links({ id, compact }: { id: string; compact?: boolean }) {
  const H = compact ? "h3" : "h2", [more, setMore] = useState<Record<string, number>>({});
  const q = useGet<{ used_by: LinkRow[]; uses: LinkRow[] }>(`/records/${id}/links`, undefined, { keep: false });
  return (
    <Load q={q}>
      {(d) => d.uses.length + d.used_by.length === 0 ? <Empty title="No connections found" className="py-8">Nothing the platform told us links to this.</Empty> : (
        <div className={cn("grid grid-cols-1 gap-x-8 gap-y-7", !compact && d.uses.length > 0 && d.used_by.length > 0 && "xl:grid-cols-2")}>
          {([["uses", "What it can use", 0], ["used_by", "Who and what uses it", 1]] as const).map(([k, title, way]) => d[k].length > 0 && (
            <section key={k} aria-label={title} className="min-w-0">
              <H className="mb-3 text-ink-2">{title} <span className="num text-ink-3">{int(d[k].length)}{d[k].length >= 500 && " or more"}</span></H>
              <ul className="space-y-3.5">
                {d[k].slice(0, compact ? 8 : (more[k] ?? 12)).map((l, i) => (
                  <li key={l.id + l.relation + i} className="flex items-center gap-3">
                    <Face platform={l.platform} type={l.native_type} person={l.identity_class === "human"} name={l.name} />
                    <div className="min-w-0 flex-1">{l.known ? <Link href={`/records/${l.id}`} className="block truncate font-medium hover:underline" title={l.name}>{l.name}</Link> : <span className="block truncate font-medium" title={l.name}>{l.name}</span>}<p className="truncate text-sm text-ink-2">{RELATION[l.relation]?.[way] ?? human(l.relation)}{Boolean(l.attributes.through) && ` through ${String(l.attributes.through)}`}{l.relation === "can_reach" && (l.attributes.writes ? ", can change it" : ", reads only")}{l.last_used_at ? `, used ${ago(l.last_used_at)}` : ""}{!l.known && ", outside what is read"}</p></div>
                    {l.score !== null && <Score value={l.score} />}
                  </li>
                ))}
              </ul>
              {!compact && d[k].length > (more[k] ?? 12) && <Button size="sm" className="mt-4" onClick={() => setMore({ ...more, [k]: (more[k] ?? 12) + 50 })}>Show {Math.min(50, d[k].length - (more[k] ?? 12))} more</Button>}
              {compact && d[k].length > 8 && <p className="mt-3 text-sm text-ink-2">And {d[k].length - 8} more on the full page.</p>}
            </section>
          ))}
        </div>
      )}
    </Load>
  );
}

const words = (v: unknown): string => v === null || v === undefined || v === "" ? "nothing" : typeof v === "boolean" ? (v ? "yes" : "no") : Array.isArray(v) ? v.map(words).join(", ") || "nothing" : typeof v === "object" ? JSON.stringify(v) : /^\d{4}-\d\d-\d\dT/.test(String(v)) ? dateTime(String(v)) : String(v);
const HOW: Record<string, [string, "good" | "bad" | "neutral", typeof Plus]> = { created: ["Added", "good", Plus], modified: ["Changed", "neutral", Pencil], deleted: ["Removed", "bad", Trash2] };
export const ChangeKind = ({ value }: { value: string }) => { const [t, tone, I] = HOW[value] ?? HOW.modified; return <Badge tone={tone}><I aria-hidden />{t}</Badge>; };
/** Before and after, one line for each property. */
export function Diff({ c }: { c: Change }) {
  if (!c.fields?.length) return <span className="text-ink-2">{c.change_type === "created" ? "Seen for the first time" : c.change_type === "deleted" ? "No longer on the platform" : "–"}</span>;
  return <ul className="space-y-1">{c.fields.map((f) => <li key={f.field} className="flex flex-wrap items-baseline gap-x-1.5"><span className="text-ink-3">{human(f.field)}:</span><span className="max-w-[16rem] truncate text-ink-2" title={words(f.before)}>{words(f.before)}</span><ArrowRight aria-label="now" className="size-3 self-center text-ink-3" /><span className="max-w-[20rem] truncate font-medium" title={words(f.after)}>{words(f.after)}</span></li>)}</ul>;
}
export function ChangeList({ id }: { id: string }) {
  const [page, setPage] = useState(1), q = useGet<PageOf<Change>>("/changes", { object_id: id, page, page_size: 20 });
  return <Load q={q}>{(d) => d.data.length === 0 ? <Empty title="No changes yet" className="py-8">Every complete read compares this with the one before and writes the differences here.</Empty> : <><ol className="space-y-5">{d.data.map((c) => <li key={c.id} className="flex flex-wrap items-start gap-x-4 gap-y-1.5"><span className="w-24 shrink-0"><ChangeKind value={c.change_type} /></span><div className="min-w-0 flex-1 basis-64"><Diff c={c} /></div><span className="shrink-0 text-sm text-ink-3">{c.actor && `${c.actor}, `}{dateTime(c.detected_at)}</span></li>)}</ol><Pager at={d.pagination} onChange={setPage} className="-mx-5 -mb-5 mt-5" /></>}</Load>;
}

const RESULT: Record<string, [string, "good" | "bad" | "wait"]> = { success: ["Allowed", "good"], denied: ["Refused", "bad"], error: ["Failed", "wait"], unknown: ["Not known", "wait"] };
/** What was done, in the words of the platform where the monitor kept them. */
export const changed = (e: Event) => (typeof e.details?.native_action === "string" && e.details.native_action ? e.details.native_action : /^[a-z_]+$/.test(e.action) ? human(e.action) : e.action);
export const Result = ({ value, code, done }: { value: string; code?: string | null; /** The word for a change that was made, where nothing was asked for. */ done?: string }) => { const t = value === "success" && done ? done : RESULT[value]?.[0] ?? human(value); return <span title={code ?? undefined} className="inline-flex items-center gap-1.5 whitespace-nowrap">{value === "success" ? <Check aria-hidden className="size-4 text-good" /> : <X aria-hidden className={cn("size-4", value === "denied" ? "text-bad" : "text-ink-3")} />}{t}</span>; };
/** Calls, newest first. */
export function EventTable({ rows, who = true }: { rows: Event[]; who?: boolean }) {
  return (
    <Table label="Calls" head={["When", ...(who ? ["Identity"] : []), "Did", { label: "On", cut: 2 }, "Result", { label: "From", cut: 1 }]}>
      {rows.map((e) => (
        <tr key={e.id}>
          <td className="whitespace-nowrap text-ink-2"><time dateTime={e.at} title={dateTime(e.at)}>{ago(e.at)}</time></td>
          {who && <td><div className="flex items-center gap-2.5"><PlatformTile name={e.platform} type={e.type} tip className="size-7" />{e.principal_id ? <Link href={`/records/${e.principal_id}`} className="max-w-48 truncate font-medium hover:underline" title={e.actor}>{e.actor}</Link> : <span className="max-w-48 truncate">{e.actor}</span>}</div></td>}
          <td><span className="flex items-center gap-2"><span className="max-w-64 truncate font-medium" title={changed(e)}>{changed(e)}</span>{e.is_write && <Badge>Changes</Badge>}</span></td>
          <td className="text-ink-2"><span className="block max-w-56 truncate" title={e.resource ?? undefined}>{e.resource ?? "–"}</span></td>
          <td><Result value={e.result} code={e.error_code} /></td>
          <td className="whitespace-nowrap text-ink-2">{e.ip ?? "–"}{e.country && `, ${country(e.country)}`}</td>
        </tr>
      ))}
    </Table>
  );
}
export function CallList({ id, compact }: { id: string; compact?: boolean }) {
  const [page, setPage] = useState(1), q = useGet<PageOf<Event>>("/activity", { principal_id: id, page, page_size: compact ? 10 : 25 });
  return <Load q={q}>{(d) => d.data.length === 0 ? <Empty title="No calls in the last days" className="py-8">Calls show up here once a connection sends its log.</Empty> : compact ? <Calls rows={d.data} /> : <><EventTable rows={d.data} who={false} /><Pager at={d.pagination} onChange={setPage} /></>}</Load>;
}
/** Calls in a narrow place, one under the other. */
export function Calls({ rows }: { rows: Event[] }) {
  return <ul className="space-y-3.5">{rows.map((e) => <li key={e.id} className="flex items-start gap-3"><ClockIcon aria-hidden className="mt-0.5 size-[18px] shrink-0 text-ink-3" /><div className="min-w-0 flex-1"><p className="truncate font-medium" title={changed(e)}>{changed(e)}</p><p className="truncate text-sm text-ink-2">{[e.resource, e.ip, country(e.country)].filter(Boolean).join(", ")}</p></div><span className="shrink-0 text-right text-sm text-ink-2"><Result value={e.result} code={e.error_code} /><br /><time dateTime={e.at} title={dateTime(e.at)}>{ago(e.at)}</time></span></li>)}</ul>;
}

const SOURCE: Record<string, string> = { aws_managed_policy: "Policy by AWS", aws_customer_policy: "Your policy", aws_inline_policy: "Written on it directly", role: "Role", grant: "Grant" };
/** What it is allowed to do, rule by rule. Everything that is a star is pointed at. */
export function Rules({ items }: { items: Entitlement[] }) {
  const [all, setAll] = useState(false), shown = all ? items : items.slice(0, 12);
  if (!items.length) return <Empty title="No permissions of its own" className="py-8">What it may do comes from its roles and groups.</Empty>;
  const List = ({ v }: { v: string[] }) => <span className="flex flex-wrap gap-1.5">{v.slice(0, 6).map((x) => <span key={x} title={x} className={cn("max-w-72 truncate rounded-sm px-1.5 py-0.5 text-sm", x === "*" || x.endsWith(":*") ? "bg-bad-soft text-bad-ink" : "bg-sunken")}>{x === "*" ? "Everything (*)" : x}</span>)}{v.length > 6 && <Tip text={v.slice(6, 40).join(", ")}><span tabIndex={0} className="py-0.5 text-sm text-ink-2">+{v.length - 6}</span></Tip>}</span>;
  const known = items.filter((e) => e.last_used_at && e.effect !== "deny"), used = known.filter((e) => within(e.last_used_at, 90)).length;
  return (
    <>
      {known.length > 1 && <div className="flex items-center gap-4 border-t px-5 py-3.5 text-ink-2"><span className="w-40 shrink-0 max-sm:w-20"><Meter label="Permissions in use" value={used} target={known.length} tone={used < known.length ? "wait" : "good"} /></span><span><b className="num font-medium text-ink">{used} of {known.length}</b> were used in the last 90 days</span></div>}
      <Table label="Permissions" head={["Permission", "May", "On", "Last used"]}>
        {shown.map((e) => (
          <tr key={e.id} className="align-top">
            <td><p className="max-w-56 truncate font-medium" title={e.source_ref}>{e.source_ref}</p><p className="text-sm text-ink-2">{e.effect === "deny" ? "Forbids" : e.role_name ? `Role ${e.role_name}` : SOURCE[e.source_type] ?? human(e.source_type)}</p>{e.is_admin_grant && <Badge tone="bad" className="mt-1">Administrator</Badge>}</td>
            <td><List v={e.actions} /></td><td><List v={e.target_resources} /></td><td className="whitespace-nowrap text-ink-2">{e.last_used_at ? ago(e.last_used_at) : "Not known"}</td>
          </tr>
        ))}
      </Table>
      {items.length > 12 && !all && <div className="border-t p-3 text-center"><Button size="sm" look="quiet" onClick={() => setAll(true)}>Show all {items.length}</Button></div>}
    </>
  );
}
const BIND: Record<string, string> = { aws_trust: "Another account or service can take it on", aws_workload_role: "A workload runs with it", entra_federated_identity: "Sign-ins from outside are accepted", entra_managed_identity_attach: "Attached to an application", k8s_pod_sa_mount: "Mounted into a workload", k8s_irsa: "Kubernetes account linked to a cloud role", jenkins_job_credential: "Used by a job", vault_auth: "Signs in to Vault", kafka_client: "Used by a client", kong_consumer: "Used by a caller" };
export function Bindings({ items }: { items: Binding[] }) {
  return <ul className="divide-y">{items.map((b) => { const who = (b as Binding & { workload_name?: string; workload_id?: string }).workload_name ?? b.workload_ref, wid = (b as Binding & { workload_id?: string }).workload_id; return <li key={b.id} className="py-3.5 first:pt-0 last:pb-0"><p className="font-medium">{BIND[b.binding_type] ?? human(b.binding_type)}</p><p className="break-all text-ink-2">{who && (wid ? <Link href={`/records/${wid}`} className="underline">{who}</Link> : who)}{b.issuer_uri && <>From {b.issuer_uri.replace(/^https:\/\//, "")}</>}{b.subject_claim && <>, for {b.subject_claim}</>}{b.bound_network_cidr && <>, only from {b.bound_network_cidr}</>}</p>{b.is_wildcard_subject && <Badge tone="bad" className="mt-1.5">Matches more than one caller</Badge>}</li>; })}</ul>;
}
export function Roles({ items }: { items: NonNullable<Rec["roles"]> }) {
  return <ul className="divide-y">{items.map((r) => <li key={r.id + (r.through ?? "")} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-3.5 first:pt-0 last:pb-0"><div className="min-w-0 flex-1 basis-52"><Link href={`/records/${r.id}`} className="font-medium hover:underline">{r.name}</Link><p className="truncate text-sm text-ink-2">{[r.through && `through ${r.through}`, r.scope && `on ${r.scope}`].filter(Boolean).join(", ") || "Everywhere"}</p></div>{r.eligible && <Badge>Only when switched on</Badge>}{r.is_admin && <Badge tone="bad"><CrownIcon aria-hidden />Administrator</Badge>}</li>)}</ul>;
}
export function Holders({ items, platform }: { items: NonNullable<Rec["holders"]>; platform: string }) {
  const n = useNames();
  return <ul className="divide-y">{items.map((h) => <li key={h.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0"><Face platform={platform} type={h.type} person={h.identity_class === "human"} name={h.name} /><div className="min-w-0 flex-1"><Link href={`/records/${h.id}`} className="block truncate font-medium hover:underline">{h.name}</Link><p className="truncate text-sm text-ink-2">{n.type(h.type)}{h.scope && `, on ${h.scope}`}{h.eligible && ", only when switched on"}</p></div>{h.score !== null && <Score value={h.score} />}</li>)}</ul>;
}
/** How long a credential still lives, in words, red when it is over. */
export function Expiry({ c }: { c: Pick<Credential, "expires_at" | "days_until_expiry"> }) {
  if (!c.expires_at) return <span className="text-ink-2">Never</span>;
  const n = c.days_until_expiry;
  return n === null ? <span className="font-medium text-bad-ink">Expired {ago(c.expires_at)}</span> : <span className={n <= 30 ? "font-medium" : "text-ink-2"} title={date(c.expires_at)}>{n === 0 ? "Today" : `In ${days(n)}`}</span>;
}
export function Creds({ items, platform }: { items: Credential[]; platform: string }) {
  if (!items.length) return <Empty title="No credentials" icon={KeyRoundIcon} className="py-8">It signs in without a stored secret, which is the safest way.</Empty>;
  return (
    <Table label="Credentials" head={["Credential", "Score", "Status", "Age", "Expires", "Last used"]}>
      {items.map((c) => (
        <tr key={c.id}>
          <td><Link href={`/records/${c.id}`} className="block max-w-72 truncate font-medium hover:underline">{c.display_name || c.name}</Link><span className="mt-1 block"><TypeTag type={c.credential_type} platform={c.platform || platform} /></span></td>
          <td><Score value={c.score} /></td><td><span className="flex flex-wrap gap-1.5"><Status value={c.status} />{c.is_exposed && <Badge tone="bad">Exposed</Badge>}{c.is_plaintext && <Badge tone="bad">Plain text</Badge>}</span></td>
          <td className="whitespace-nowrap text-ink-2">{days(c.age_days)}</td><td className="whitespace-nowrap"><Expiry c={c} /></td><td className="whitespace-nowrap text-ink-2">{c.last_used_at ? ago(c.last_used_at) : "Never seen"}</td>
        </tr>
      ))}
    </Table>
  );
}
const KeyRoundIcon = ({ className }: { className?: string }) => <KeyIcon className={className} />;
export const Facts = ({ r, className }: { r: Rec; className?: string }) => <Rows items={recordRows(r)} className={className} />;
