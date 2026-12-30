"use client";
import { CrownIcon, FingerprintIcon, KeyIcon, UserMinusIcon, UsersThreeIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { human, int, percent, plural } from "@/lib/format";
import { useGet, useNames, useScope } from "@/lib/hooks";
import type { Inventory } from "@/lib/types";
import { Bars, Lines, Wheel } from "@/components/charts";
import { PlatformTile } from "@/components/brand";
import { Stats } from "@/components/stats";
import { Empty, LinkButton, Load, Page, Panel } from "@/components/ui";

const USED: Record<string, [string, string]> = { used_7d: ["Last 7 days", "var(--band-healthy)"], used_30d: ["Last 30 days", "var(--series-1)"], used_90d: ["Last 90 days", "var(--series-2)"], idle_90d: ["Longer ago", "var(--band-poor)"], never_used: ["Never seen", "var(--ink-3)"] };
const month = (d: string) => new Date(d).toLocaleDateString("en-GB", { month: "short", year: "2-digit" });
type Counted = { type: string; count: number }[];
/** The largest first, and the rest as one line, so that a panel keeps its size however many there are. */
const top = (l: Counted, n = 7): Counted => (l.length > n + 1 ? [...l.slice(0, n), { type: "\u0000", count: l.slice(n).reduce((a, x) => a + x.count, 0) }] : l);
export default function InventoryPage() {
  const q = useGet<Inventory>("/dashboard/overview");
  const k = q.data?.kpis, part = (n: number, all: number) => (all ? `${percent(Math.round((n / all) * 100))} of all` : "");
  return (
    <Page wide title="Inventory" about="Everything that can sign in on your platforms, and what it signs in with.">
      <Stats label="Inventory in numbers" items={[
        { key: "n", label: "Non-human", icon: FingerprintIcon, value: k ? int(k.non_human_identities) : "–", note: k && `and ${plural(k.total_identities - k.non_human_identities, "person", "people")}`, href: "/identities" },
        { key: "c", label: "Credentials", icon: KeyIcon, value: k ? int(k.total_credentials) : "–", note: k && `${int(k.long_lived_credentials)} long-lived`, href: "/credentials" },
        { key: "p", label: "Administrators", icon: CrownIcon, value: k ? int(k.privileged_identities) : "–", note: k && part(k.privileged_identities, k.total_identities), href: "/identities?privileged=1" },
        { key: "u", label: "Without an owner", icon: UserMinusIcon, value: k ? int(k.unowned_identities) : "–", note: k && part(k.unowned_identities, k.non_human_identities), href: "/identities?unowned=1" }]} />
      <div className="mt-5"><Load q={q}>{(d) => <Charts d={d} />}</Load></div>
    </Page>
  );
}
function Break({ title, list, name, face, pick }: { title: string; list: Counted; name: (t: string) => string; face?: (t: string) => React.ReactNode; pick: (t: string) => void }) {
  const items = top(list);
  return <Panel title={title}>{list.length ? <Bars label={title} data={items.map((x) => ({ key: x.type || "\u0001", face: face?.(x.type), label: x.type === "\u0000" ? `${int(list.length - items.length + 1)} more` : x.type ? name(x.type) : "Not known", value: x.count }))} onPick={(v) => v > "\u0001" && pick(v)} /> : <p className="text-ink-2">Not known yet.</p>}</Panel>;
}
function Charts({ d }: { d: Inventory }) {
  const scope = useScope(), only = scope.platforms.length === 1, n = useNames(), router = useRouter(), c = d.charts, used = c.credential_utilization.filter((x) => x.count > 0), go = (param: string) => (v: string) => router.push(`/identities?${param}=${encodeURIComponent(v)}`);
  if (!d.kpis.total_identities && !d.kpis.total_credentials) return <Empty title="Nothing read yet" icon={UsersThreeIcon}>Connect a platform to see its identities here.</Empty>;
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 xl:grid-cols-3">
      <Panel title="Made in each month" about="Non-human identities of the last 12 months that still exist" className="lg:col-span-2"><Lines area label="Identities made in each month" height={210} data={c.machines_by_month} series={[{ key: "count", label: "Made", color: "var(--series-1)" }]} when={month} /></Panel>
      <Panel title="Credentials by last use" about="What nobody uses can go" actions={<LinkButton size="sm" look="quiet" href="/credentials?unused=90">Unused</LinkButton>} className="lg:max-xl:col-span-2">{used.length ? <Wheel label="Credentials by last use" unit="credentials" parts={used.map((x) => ({ key: x.bucket, label: USED[x.bucket]?.[0] ?? human(x.bucket), value: x.count, color: USED[x.bucket]?.[1] ?? "var(--ink-3)" }))} /> : <p className="text-ink-2">No credentials yet.</p>}</Panel>
      <Break title="Platforms" list={c.identities_by_platform} pick={(v) => scope.set({ platforms: only ? [] : [v] })} name={n.short} face={(t) => t > "\u0001" && <PlatformTile name={t} className="size-6 rounded-[6px]" />} />
      <Break title="Kinds" list={c.machines_by_type} pick={go("type")} name={n.type} />
      <Break title="Environments" list={c.machines_by_environment} pick={go("env")} name={human} />
      <Break title="Regions" list={c.machines_by_region} pick={go("region")} name={(t) => t} />
      <Break title="Owners" list={c.machines_by_team} pick={go("team")} name={(t) => t} />
      <Panel title="Ending within 30 days" actions={<LinkButton size="sm" look="quiet" href="/credentials?expires=30">All</LinkButton>}>{c.credentials_expiring_soon.length ? <ul className="space-y-3">{c.credentials_expiring_soon.slice(0, 6).map((x) => <li key={x.id} className="flex items-center gap-3"><PlatformTile name={x.platform} type={x.credential_type} className="size-7" /><span className="min-w-0 flex-1"><Link href={`/records/${x.id}`} className="block truncate font-medium hover:underline">{x.name}</Link>{x.principal_name && <span className="block truncate text-sm text-ink-2">{x.principal_name}</span>}</span><span className="num shrink-0 text-ink-2">{x.days_until_expiry < 1 ? "Today" : plural(x.days_until_expiry, "day")}</span></li>)}</ul> : <p className="text-ink-2">Nothing ends soon.</p>}</Panel>
    </div>
  );
}
