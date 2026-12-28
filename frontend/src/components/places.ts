import { BinocularsIcon, ChartLineUpIcon, ClockCounterClockwiseIcon, FileTextIcon, FingerprintIcon, GaugeIcon, GearSixIcon, GraphIcon, HouseIcon, KeyIcon, ListChecksIcon, PlugsConnectedIcon, PulseIcon, ScrollIcon, SirenIcon, SlidersHorizontalIcon, StackIcon, UserGearIcon, UsersThreeIcon, WarningDiamondIcon, WrenchIcon, EyeSlashIcon, UsersIcon, type Icon } from "@phosphor-icons/react";
import type { Can, Home } from "@/lib/types";

export type Badges = Home["waiting"];
export type Item = { href: string; label: string; icon: Icon; badge?: keyof Badges; words?: string; also?: string[]; need?: Can };
export type Place = Omit<Item, "href"> & { items: Item[]; low?: boolean };
/** Seven places for the work, and settings at the bottom. Everything else is one step inside them. */
export const PLACES: Place[] = [
  { label: "Home", icon: HouseIcon, items: [{ href: "/home", label: "Home", icon: HouseIcon, words: "overview dashboard today" }] },
  { label: "Inventory", icon: FingerprintIcon, items: [
    { href: "/identities", label: "Non-human", icon: FingerprintIcon, words: "identities nhi service accounts roles applications machine discovery", also: ["/records"] },
    { href: "/people", label: "People", icon: UsersThreeIcon, words: "human users directory" },
    { href: "/credentials", label: "Credentials", icon: KeyIcon, words: "keys secrets tokens certificates passwords rotation expiry" },
    { href: "/roles", label: "Roles and groups", icon: UsersIcon, words: "access policies permissions" },
    { href: "/resources", label: "Resources", icon: StackIcon, words: "buckets databases queues repositories" },
    { href: "/changes", label: "Changes", icon: ClockCounterClockwiseIcon, words: "added removed modified history" },
  ] },
  { label: "Posture", icon: GaugeIcon, items: [
    { href: "/posture", label: "Score", icon: GaugeIcon, words: "ispm posture score trend frameworks compliance" },
    { href: "/checks", label: "Checks", icon: ListChecksIcon, words: "rules policies" },
    { href: "/findings", label: "Findings", icon: WarningDiamondIcon, words: "issues problems failed" },
  ] },
  { label: "Threats", icon: SirenIcon, badge: "alerts", items: [
    { href: "/alerts", label: "Alerts", icon: SirenIcon, badge: "alerts", words: "notifications critical" },
    { href: "/behaviour", label: "Behaviour", icon: PulseIcon, badge: "anomalies", words: "genome baseline anomalies unusual" },
    { href: "/activity", label: "Activity", icon: ChartLineUpIcon, words: "logs events calls" },
    { href: "/exposure", label: "Exposed secrets", icon: EyeSlashIcon, badge: "leaks", words: "leaks credential exposure repositories code scanning", need: "exposure" },
    { href: "/investigations", label: "Investigations", icon: BinocularsIcon, words: "incident threat case timeline" },
  ] },
  { label: "Fixes", icon: WrenchIcon, badge: "plans_review", items: [{ href: "/plans", label: "Fixes", icon: WrenchIcon, badge: "plans_review", words: "remediation plans approvals" }] },
  { label: "Access graph", icon: GraphIcon, items: [{ href: "/graph", label: "Access graph", icon: GraphIcon, words: "relationships who can reach blast radius" }] },
  { label: "Reports", icon: FileTextIcon, items: [{ href: "/reports", label: "Reports", icon: FileTextIcon, words: "pdf excel csv export" }] },
  { label: "Settings", icon: GearSixIcon, low: true, items: [
    { href: "/integrations", label: "Integrations", icon: PlugsConnectedIcon, words: "connect platform aws entra okta kubernetes jenkins accounts" },
    { href: "/users", label: "Users and roles", icon: UserGearIcon, words: "team access permissions", need: "users" },
    { href: "/trusted", label: "Trusted accounts", icon: SlidersHorizontalIcon, words: "vendors partners external outside" },
    { href: "/audit", label: "Audit log", icon: ScrollIcon, words: "history who did what" },
  ] },
];
export const isOn = (path: string, i: Item) => [i.href, ...(i.also ?? [])].some((h) => path === h || path.startsWith(`${h}/`));
export const placeOf = (path: string) => PLACES.find((p) => p.items.some((i) => isOn(path, i)));
