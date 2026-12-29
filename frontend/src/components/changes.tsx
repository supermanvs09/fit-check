"use client";
import { ArrowRight, Minus, Plus } from "lucide-react";
import { BinocularsIcon, CheckCircleIcon, GearFineIcon, GraphIcon, LockKeyIcon, LockKeyOpenIcon, PlusMinusIcon, WarningDiamondIcon, type Icon } from "@phosphor-icons/react";
import Link from "next/link";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { date, dateTime, human, plural } from "@/lib/format";
import { useCan, useGet, useNames } from "@/lib/hooks";
import type { Change, ChangeFull, ChangeSet, Effect, Field, PageOf, Touched } from "@/lib/types";
import { PlatformStack, PlatformTile } from "./brand";
import { CaseDialog } from "./case-form";
import { FindingDrawer } from "./finding";
import { Face, Owner, Score, Severity, Status, Who } from "./labels";
import { BIND, FACT, fact, SENSE, SOURCE, STORE } from "./record";
import { Badge, Button, Empty, LinkButton, Load, Pager, Table } from "./ui";

/** What a change means for who can do what. This is what somebody looks for first. */
export const EFFECT: Record<Effect, { name: string; about: string; icon: Icon; color: string; text: string; soft: string }> = {
  more: { name: "More access", about: "Somebody or something can do more than before", icon: LockKeyOpenIcon, color: "var(--bad)", text: "text-bad-ink", soft: "bg-bad-soft text-bad-ink" },
  less: { name: "Less access", about: "Rights were taken away, or a protection was switched on", icon: LockKeyIcon, color: "var(--good)", text: "text-good-ink", soft: "bg-good-soft text-good-ink" },
  object: { name: "New and removed", about: "Identities, credentials and resources that came or went", icon: PlusMinusIcon, color: "var(--brand)", text: "text-brand-ink", soft: "bg-brand-soft text-brand-ink" },
  care: { name: "Maintenance", about: "Owners, rotations and other settings that open nothing", icon: GearFineIcon, color: "var(--ink-3)", text: "text-ink-2", soft: "bg-sunken text-ink-2" },
};
export const EFFECTS = Object.keys(EFFECT) as Effect[];
export const Sign = ({ effect, className }: { effect: Effect; className?: string }) => { const E = EFFECT[effect] ?? EFFECT.care; return <span aria-hidden className={cn("grid size-6 shrink-0 place-items-center rounded-[7px]", E.soft, className)}><E.icon weight="bold" className="size-3.5" /></span>; };

const NAME: Record<string, string> = { ...FACT, owner_team: "Owner", owner_contact: "Contact", last_rotated_at: "Last rotated", is_privileged: "Administrator", is_admin: "Administrator role", is_admin_grant: "Administrator rights", is_public: "Open to the internet", is_enabled: "Switched on", expires_at: "Expires", is_long_lived: "Never ends by itself", is_plaintext: "In plain text", scope: "Applies to", actions: "Allowed to", target_resources: "On", conditions: "Only when", trust_condition: "Only when", bound_network_cidr: "Only from", subject_claim: "Who may use it", issuer_uri: "Sign-ins from", workload_ref: "Workload", sensitivity: "Sensitivity", display_name: "Name", resource_path: "Path", secret_store: "Kept in", principal_id: "Belongs to", principal_type: "Type", identity_class: "Kind", file_system_path: "File", external_id: "Needs an external id", account: "Account", is_eligible_only: "Only when switched on" };
const nameOf = (f: string) => NAME[f] ?? human(f.replace(/^is_/, ""));
const KIND: Record<string, [one: string, many: string]> = { principal: ["identity", "identities"], credential: ["credential", "credentials"], access_role: ["role", "roles"], directory_group: ["group", "groups"], role_assignment: ["identity", "identities"], entitlement: ["identity", "identities"], binding: ["identity", "identities"], resource: ["resource", "resources"] };
export const kindOf = (c: string, n: number) => plural(n, ...(KIND[c] ?? ["object", "objects"]));
const NEW: Record<string, string> = { principal: "New identity", credential: "New credential", access_role: "New role", directory_group: "New group", role_assignment: "Role given", entitlement: "Right given", binding: "Trust added", resource: "New resource" };
const GONE: Record<string, string> = { principal: "Identity removed", credential: "Credential removed", access_role: "Role removed", directory_group: "Group removed", role_assignment: "Role taken away", entitlement: "Right taken away", binding: "Trust removed", resource: "Resource removed" };
const none = (v: unknown) => v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length);

/** What was done, in two or three words. */
export function deed(x: { object_class: string; change_type: string; effect: Effect }, fields: Field[]): string {
  if (x.change_type === "created") return NEW[x.object_class] ?? "New";
  if (x.change_type === "deleted") return GONE[x.object_class] ?? "Removed";
  const at = (...k: string[]) => fields.find((f) => k.includes(f.field)), way = (f: Field, set: string, off: string, moved: string) => (none(f.before) ? set : none(f.after) ? off : moved);
  let f: Field | undefined;
  if (at("actions", "target_resources", "scope")) return x.effect === "more" ? "Rights widened" : x.effect === "less" ? "Rights narrowed" : "Rights changed";
  if ((f = at("is_privileged", "is_admin", "is_admin_grant"))) return f.after === true ? "Made administrator" : "No longer administrator";
  if ((f = at("is_public"))) return f.after === true ? "Opened to the internet" : "Closed to the internet";
  if ((f = at("is_enabled"))) return f.after === true ? "Switched on" : "Switched off";
  if ((f = at("owner_team"))) return way(f, "Owner set", "Owner removed", "Owner changed");
  if ((f = at("expires_at"))) return way(f, "End date set", "End date removed", "End date moved");
  if (at("last_rotated_at")) return "Rotated";
  if (fields.length === 1 && typeof fields[0].after === "boolean") return `${nameOf(fields[0].field)}: ${fields[0].after ? "on" : "off"}`;
  return fields.length === 1 ? `${nameOf(fields[0].field)} changed` : fields.length ? `${fields.length} settings changed` : "Changed";
}

/** A value as a person would write it. */
function Value({ f, v }: { f: string; v: unknown }) {
  const n = useNames();
  if (f === "owner_team") return <Owner team={v as string | null} />;
  if (none(v)) return <span className="text-ink-3">{f === "last_rotated_at" ? "Never" : f === "expires_at" ? "No end date" : "Nothing"}</span>;
  if (f === "sensitivity") return <>{SENSE[String(v)]?.[0] ?? human(String(v))}</>;
  if (f === "secret_store") return <>{STORE[String(v)] ?? human(String(v))}</>;
  if (f === "principal_type") return <>{n.type(String(v))}</>;
  if (f === "status") return <Status value={String(v)} />;
  if (Array.isArray(v)) return <Many v={v.map(String)} />;
  if (typeof v === "object") return <>{Object.entries(v as object).map(([k, x]) => `${nameOf(k)}: ${typeof x === "boolean" ? (x ? "yes" : "no") : typeof x === "object" ? JSON.stringify(x) : x}`).join(", ")}</>;
  if (/^\d{4}-\d\d-\d\dT/.test(String(v))) return <>{date(String(v))}</>;
  return <span className="wrap-anywhere">{fact(f, v)}</span>;
}
/** Rights as small labels. What is new or gone against the other side stands out. */
function Many({ v, was, how }: { v: string[]; was?: string[]; how?: "new" | "gone" }) {
  const [all, setAll] = useState(false), shown = all ? v : v.slice(0, 8), odd = (x: string) => was !== undefined && !was.includes(x);
  return (
    <ul className="flex flex-wrap gap-1.5">
      {[...shown].sort((a, b) => Number(odd(b)) - Number(odd(a))).map((x) => <li key={x} title={x} className={cn("inline-flex max-w-full items-center gap-1 rounded-sm px-1.5 py-0.5 text-sm", !odd(x) ? "bg-sunken text-ink-2" : how === "new" ? "bg-bad-soft font-medium text-bad-ink" : how === "gone" ? "bg-good-soft font-medium text-good-ink" : "bg-sunken font-medium")}>{odd(x) && how && (how === "new" ? <Plus aria-label="new" className="size-3 shrink-0" /> : <Minus aria-label="gone" className="size-3 shrink-0" />)}<span className="truncate">{x === "*" ? "Everything (*)" : x}</span></li>)}
      {v.length > shown.length && <li><button type="button" className="rounded-sm px-1.5 py-0.5 text-sm text-ink-2 hover:bg-active" onClick={() => setAll(true)}>+{v.length - shown.length} more</button></li>}
    </ul>
  );
}

type Line = [label: string, value: React.ReactNode];
function Side({ title, when, lines, empty, now, tint }: { title: string; when: string; lines: Line[]; empty: string; now?: boolean; tint?: string }) {
  return (
    <section className={cn("min-w-0 flex-1 rounded-lg border", now ? "bg-surface" : "bg-soft", !lines.length && "border-dashed")} style={now && tint && lines.length ? { borderColor: `color-mix(in oklab, ${tint} 45%, var(--line))` } : undefined}>
      <header className="flex flex-wrap items-baseline justify-between gap-x-3 border-b px-4 py-2.5"><h3 className="font-medium">{title}</h3><span className="text-sm text-ink-3">{when}</span></header>
      {lines.length ? <dl className="space-y-3 px-4 py-3.5">{lines.map(([l, v]) => <div key={l}><dt className="mb-0.5 text-sm text-ink-3">{l}</dt><dd className="min-w-0">{v}</dd></div>)}</dl> : <p className="px-4 py-3.5 text-ink-2">{empty}</p>}
    </section>
  );
}
/** How it was and how it is, side by side, with the time each of them holds for. */
function Compare({ d }: { d: ChangeFull }) {
  const n = useNames(), it = d.items[0], fields = it.fields, tint = EFFECT[d.effect].color, was: Line[] = [], is: Line[] = [];
  if (d.change_type === "modified") {
    const list = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
    for (const f of fields) {
      const l = nameOf(f.field), many = Array.isArray(f.before) || Array.isArray(f.after);
      was.push([l, many ? <Many key="b" v={list(f.before)} was={list(f.after)} how="gone" /> : <Value key="b" f={f.field} v={f.before} />]);
      is.push([l, many ? <Many key="a" v={list(f.after)} was={list(f.before)} how="new" /> : <span key="a" className="font-medium"><Value f={f.field} v={f.after} /></span>]);
    }
    if (d.rule && !fields.some((f) => f.field === "target_resources")) for (const side of [was, is]) side.push(["On", <Many key="t" v={d.rule.targets} />]);
  } else {
    const o: Line[] = [], r = d.rule, g = d.given, b = d.bound, how = d.change_type === "created" ? "new" as const : undefined;
    if (r) o.push([r.deny ? "Forbidden to" : "Allowed to", <Many key="a" v={r.actions} was={how && !r.deny ? [] : undefined} how={how} />], ["On", <Many key="t" v={r.targets} />], ["Comes from", r.role ? <Link key="r" href={`/records/${r.role_id}`} className="hover:underline">Role {r.role}</Link> : SOURCE[r.source] ?? human(r.source)]);
    if (g) o.push(["Role", <span key="r" className="flex flex-wrap items-center gap-2"><Link href={`/records/${g.role_id}`} className="font-medium hover:underline">{g.role}</Link>{g.admin && <Badge tone="bad">Administrator</Badge>}{g.eligible && <Badge>Only when switched on</Badge>}</span>], ...(g.actions.length ? [["Allowed to", <Many key="a" v={g.actions} was={how ? [] : undefined} how={how} />] as Line] : []), ...(g.scope ? [["On", <span key="s" className="wrap-anywhere">{g.scope}</span>] as Line] : []));
    if (b) o.push(["Way in", BIND[b.kind] ?? human(b.kind)], ...([["Workload", b.workload], ["Sign-ins from", b.issuer], ["Who may use it", b.subject], ["Only from", b.network]] as [string, string | null][]).filter(([, v]) => v).map(([l, v]): Line => [l, <span key={l} className="wrap-anywhere font-medium">{v}</span>]), ...Object.entries(b.trust ?? {}).map(([k, v]): Line => [nameOf(k), <span key={k} className="wrap-anywhere font-medium"><Value f={k} v={v} /></span>]));
    if (!r && !g && !b) o.push(["Type", n.type(it.type ?? "") || human(d.object_class)], ...(d.object_class === "principal" || d.resource ? [["Owner", <Owner key="o" team={d.resource?.owner_team ?? it.owner_team} />] as Line] : []), ...(d.resource ? [["Open to the internet", d.resource.public ? <span key="p" className="font-medium text-bad-ink">Yes</span> : "No"] as Line, ...(d.resource.sensitivity ? [["Sensitivity", SENSE[d.resource.sensitivity]?.[0] ?? human(d.resource.sensitivity)] as Line] : [])] : []));
    (how ? is : was).push(...o);
  }
  return (
    <div className="flex items-stretch gap-3 @max-lg:flex-col">
      <Side title="Before" when={d.seen_before ? `as of ${dateTime(d.seen_before)}` : ""} lines={was} empty="It was not there." />
      <span aria-hidden className="grid size-7 shrink-0 place-items-center self-center rounded-full border bg-surface text-ink-2 @max-lg:-my-5 @max-lg:rotate-90"><ArrowRight className="size-3.5" /></span>
      <Side title="After" when={`since ${dateTime(d.at)}`} lines={is} empty="It is gone." now tint={tint} />
    </div>
  );
}

const Fact = ({ label, children }: { label: string; children: React.ReactNode }) => <div className="min-w-0"><dt className="text-sm text-ink-3">{label}</dt><dd className="mt-0.5 min-w-0">{children}</dd></div>;
/** Everything about one change, or about the same change on many things. */
export function ChangeDetail({ d, plain }: { d: ChangeFull; plain?: boolean }) {
  const it = d.items[0], many = d.n > 1, n = useNames(), can = useCan(), [open, setOpen] = useState(""), [ask, setAsk] = useState(false), a = d.after;
  const E = EFFECT[d.effect], what = deed(d, it.fields), id = it.principal_id ?? it.object_id, there = a?.there !== false, moved = a && a.score_before !== null && a.score_after !== null && Math.round(a.score_before) !== Math.round(a.score_after);
  const quiet = a && !moved && !a.opened.length && !a.closed.length && !a.with.length && !a.plan;
  return (
    <div className="@container space-y-7">
      <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="flex min-w-0 items-center gap-3.5">
          {many ? <Sign effect={d.effect} className="size-11 rounded-[11px] [&_svg]:size-5" /> : <Face platform={it.platform} type={it.type} person={it.person} name={it.name ?? ""} className="size-11" />}
          <div className="min-w-0">
            <h2 className={cn("wrap-anywhere text-lg", plain && "sr-only")}>{many ? `${what}: ${kindOf(d.object_class, d.n)}` : it.name || "Unnamed"}</h2>
            <p className="text-ink-2">{many ? (it.right ?? `On ${date(d.at)}`) : [n.type(it.type ?? ""), it.connection_name].filter(Boolean).join(", ")}</p>
          </div>
        </div>
        {!many && there && <div className="flex flex-wrap gap-2"><LinkButton size="sm" href={`/graph?focus=${id}`}><GraphIcon />Access graph</LinkButton><LinkButton size="sm" href={`/records/${id}`}>Open</LinkButton></div>}
      </header>
      <section>
        <div className="mb-3.5 flex flex-wrap items-center gap-x-3 gap-y-1.5"><p className="text-md font-medium">{what}{!many && it.right && <span className="text-ink-2">{d.change_type === "modified" ? " in" : ":"} {it.right}</span>}</p><Badge className={E.soft}><E.icon weight="bold" />{E.name}</Badge></div>
        {many ? <Touches d={d} /> : <Compare d={d} />}
      </section>
      <dl className="grid gap-x-6 gap-y-4 border-y py-4 @md:grid-cols-3">
        <Fact label="Made by">{d.actor ? <Who value={d.actor} /> : <span className="text-ink-2">The platform does not say</span>}</Fact>
        <Fact label="When">{many ? date(d.at) : d.seen_before ? <>Between {dateTime(d.seen_before)} and {dateTime(d.at)}</> : <>Before {dateTime(d.at)}</>}</Fact>
        <Fact label={many ? "Platforms" : "Connection"}>{many ? <PlatformStack names={[...new Set(d.items.map((x) => x.platform))]} max={6} /> : <Link href={`/integrations/${d.connection_id}`} className="hover:underline">{it.connection_name}</Link>}</Fact>
      </dl>
      {a && (
        <section>
          <h3 className="mb-3 text-md">What followed</h3>
          {quiet ? <p className="text-ink-2">Nothing. The score stayed as it was, and no finding was opened or closed.</p> : (
            <div className="space-y-5">
              {moved && <p className="flex flex-wrap items-center gap-2.5"><span className="text-ink-2">Score of {it.name}</span><Score value={a.score_before} /><ArrowRight aria-label="then" className="size-4 text-ink-3" /><Score value={a.score_after} />{a.score_now !== null && Math.round(a.score_now) !== Math.round(a.score_after!) && <span className="text-sm text-ink-2">today {Math.round(a.score_now)}</span>}</p>}
              {a.plan && <p className="flex flex-wrap items-center gap-2"><CheckCircleIcon aria-hidden weight="fill" className="size-5 text-good" />Planned here, in <Link href={`/plans/${a.plan.id}`} className="font-medium underline">fix #{a.plan.number}</Link></p>}
              {([["Findings opened", a.opened], ["Findings closed", a.closed]] as const).map(([t, list]) => list.length > 0 && <div key={t}><p className="mb-1 text-sm text-ink-3">{t}</p><ul className="divide-y">{list.map((f) => <li key={f.id}><button type="button" onClick={() => setOpen(f.id)} className="flex w-full items-center gap-3 py-2 text-left hover:underline"><Severity value={f.severity} className="w-24 shrink-0" /><span className="min-w-0 flex-1 truncate font-medium">{f.name}</span>{t === "Findings opened" && (f.status === "resolved" ? <Badge tone="good">Fixed since</Badge> : <Status value={f.status} />)}</button></li>)}</ul></div>)}
              {a.with.length > 0 && <div><p className="mb-1.5 text-sm text-ink-3">In the same read</p><ul className="space-y-2">{a.with.map((w) => <li key={w.id} className="flex items-center gap-2.5"><Sign effect={w.effect} /><span className="min-w-0 truncate"><span className="font-medium">{deed(w, w.fields)}</span>{w.name && (w.object_class !== "principal" || w.holder) && <span className="text-ink-2">{w.holder ? `: ${w.holder}` : `: ${w.name}`}</span>}</span></li>)}</ul></div>}
            </div>
          )}
        </section>
      )}
      {!many && d.effect === "more" && d.object_class !== "resource" && there && can("write") && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-soft px-4 py-3.5"><p className="flex items-center gap-2.5"><WarningDiamondIcon aria-hidden className="size-5 text-ink-2" />Not expected?</p><Button size="sm" onClick={() => setAsk(true)}><BinocularsIcon />Investigate</Button></div>
      )}
      {open && <FindingDrawer id={open} onClose={() => setOpen("")} />}
      {ask && <CaseDialog start={id} onClose={() => setAsk(false)} />}
    </div>
  );
}
/** The things a set of changes touched, each with its own before and after. */
function Touches({ d }: { d: ChangeFull }) {
  const f = d.items[0].fields.find((x) => x.field === "owner_team") ?? d.items[0].fields[0], more = d.n - d.items.length, one = (x: Touched) => x.fields.find((y) => y.field === f?.field);
  return (
    <div className="overflow-hidden rounded-lg border">
      <Table label="What it touched" head={["Name", ...(f && d.change_type === "modified" ? ["Before", "After"] : ["Connection"])]}>
        {d.items.map((x) => { const v = one(x); return (
          <tr key={x.id}>
            <td><span className="flex min-w-0 items-center gap-3"><Face platform={x.platform} type={x.type} person={x.person} name={x.name ?? ""} className="size-7 rounded-[7px]" /><Link href={`/records/${x.principal_id && d.object_class !== "credential" ? x.principal_id : x.object_id}`} className="max-w-52 truncate font-medium hover:underline" title={x.name ?? ""}>{x.name || "Unnamed"}</Link></span></td>
            {f && d.change_type === "modified" ? <><td className="text-ink-2"><Value f={f.field} v={v?.before} /></td><td><Value f={f.field} v={v?.after} /></td></> : <td className="text-ink-2">{x.connection_name}</td>}
          </tr>); })}
      </Table>
      {more > 0 && <p className="border-t px-4 py-3 text-sm text-ink-2">And {more} more. Narrow the list to see them.</p>}
    </div>
  );
}
/** A set of changes as one line of a list: on what, what was done, and when. */
export function SetLine({ r, when }: { r: ChangeSet; when: string }) {
  const it = r.items[0], many = r.n > 1;
  return (
    <>
      {many ? <Faces r={r} /> : <Face platform={it.platform} type={it.type} person={it.person} name={it.name ?? ""} />}
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-3"><span className="min-w-0 flex-1 truncate font-medium" title={many ? undefined : it.name ?? undefined}>{many ? kindOf(r.object_class, r.n) : it.name || "Unnamed"}</span><time dateTime={r.at} title={dateTime(r.at)} className="num shrink-0 text-sm text-ink-3">{when}</time></span>
        <span className="mt-0.5 flex items-center gap-2 text-sm"><span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: EFFECT[r.effect].color }} /><span className="min-w-0 truncate text-ink-2">{deed(r, it.fields)}{it.right && `${r.change_type === "modified" ? " in" : ":"} ${it.right}`}</span><span className="sr-only">. {EFFECT[r.effect].name}</span></span>
      </span>
    </>
  );
}
function Faces({ r }: { r: ChangeSet }) {
  if (r.platforms.length < 2) return <PlatformTile name={r.platforms[0]} type={r.items[0].type} />;
  return <span aria-hidden className="relative size-9 shrink-0">{r.platforms.slice(0, 2).map((x, i) => <PlatformTile key={x} name={x} className={cn("absolute size-[1.3rem] rounded-[6px] ring-2 ring-surface", i ? "bottom-0 right-0" : "left-0 top-0")} />)}</span>;
}
/** One change in a few words, for places that only point at it: what was done, and what it was and is. */
export function Short({ c }: { c: { object_class: string; change_type: string; effect: Effect; fields: Field[] } }) {
  if (c.change_type !== "modified") return null;
  return <ul className="mt-1 space-y-1">{c.fields.map((f) => { const l = (v: unknown) => (Array.isArray(v) ? v.map(String) : []), many = Array.isArray(f.before) || Array.isArray(f.after), plus = l(f.after).filter((x) => !l(f.before).includes(x)), minus = l(f.before).filter((x) => !l(f.after).includes(x)); return (
    <li key={f.field} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-ink-2"><span>{nameOf(f.field)}</span>{many ? <>{plus.length > 0 && <Many v={plus} was={[]} how="new" />}{minus.length > 0 && <Many v={minus} was={[]} how="gone" />}</> : <><Value f={f.field} v={f.before} /><ArrowRight aria-label="now" className="size-3 text-ink-3" /><span className="text-ink"><Value f={f.field} v={f.after} /></span></>}</li>); })}</ul>;
}
/** Everything that changed about one record, newest first. */
export function ChangeList({ id }: { id: string }) {
  const [page, setPage] = useState(1), q = useGet<PageOf<Change>>("/changes", { object_id: id, page, page_size: 20 });
  return <Load q={q}>{(d) => d.data.length === 0 ? <Empty title="No changes yet" className="py-8">Every complete read compares this with the one before and writes the differences here.</Empty> : (
    <>
      <ol>{d.data.map((c, i) => (
        <li key={c.id} className="relative flex gap-4 pb-6 last:pb-0">
          {i < d.data.length - 1 && <span aria-hidden className="absolute bottom-0 left-3 top-7 w-px bg-line" />}
          <Sign effect={c.effect} />
          <div className="min-w-0 flex-1"><div className="flex flex-wrap items-baseline justify-between gap-x-4"><p className="min-w-0 wrap-anywhere"><Link href={`/changes?open=${c.id}&days=90`} className="font-medium hover:underline">{deed(c, c.fields)}</Link>{c.display_name && c.object_id !== id && <span className="text-ink-2">{c.change_type === "modified" ? " in" : ":"} {c.display_name}</span>}</p><span className="shrink-0 text-sm text-ink-3">{dateTime(c.detected_at)}</span></div>
            <Short c={c} />{c.actor && <p className="mt-1.5 text-sm"><Who value={c.actor} /></p>}</div>
        </li>))}</ol>
      <Pager at={d.pagination} onChange={setPage} className="-mx-5 -mb-5 mt-5" />
    </>)}</Load>;
}
