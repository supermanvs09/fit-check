import { BinocularsIcon, ChartDonutIcon, CheckCircleIcon, ListChecksIcon, ListNumbersIcon, SealCheckIcon, StampIcon, UsersFourIcon, IdentificationCardIcon, ClockCounterClockwiseIcon, FileTextIcon, FingerprintIcon, GaugeIcon, GearSixIcon, GraphIcon, HouseIcon, KeyIcon, PlugsConnectedIcon, DnaIcon, BellIcon, TrayIcon, ScrollIcon, ShieldWarningIcon, SirenIcon, SlidersHorizontalIcon, StackIcon, UserGearIcon, UsersThreeIcon, WarningDiamondIcon, WrenchIcon, EyeSlashIcon, UsersIcon, type Icon } from "@phosphor-icons/react";
import type { Can, Home } from "@/lib/types";

export type Badges = Home["waiting"];
export type Item = { href: string; label: string; icon: Icon; badge?: keyof Badges; words?: string; also?: string[]; need?: Can; empty?: string };
/** `part` is the heading it stands under in the menu; a place without one is opened from somewhere else. */
export type Place = Omit<Item, "href"> & { items: Item[]; part?: "General" | "Detection" | "Low" };
/** The places for the work in two groups, and settings at the bottom. What belongs together is a tab inside one place. */
export const PLACES: Place[] = [
  { label: "Home", part: "General", icon: HouseIcon, items: [{ href: "/home", label: "Home", icon: HouseIcon, words: "overview dashboard today" }] },
  { label: "Inventory", part: "General", icon: FingerprintIcon, items: [
    { href: "/inventory", empty: "How many identities and credentials you have, of which kind, where and since when.", label: "Overview", icon: ChartDonutIcon, words: "inventory summary regions environments" },
    { href: "/identities", empty: "Roles, service accounts, applications, workloads and machines, each with its owner, its score and what it can reach.", label: "Non-human", icon: FingerprintIcon, words: "identities nhi service accounts roles applications machine discovery", also: ["/records", "/activity"] },
    { href: "/people", empty: "The people in your directories, and which machine identities they made or own.", label: "People", icon: UsersThreeIcon, words: "human users directory" },
    { href: "/credentials", empty: "Keys, tokens, secrets and certificates: how old they are, when they expire and who uses them. Never the secret itself.", label: "Credentials", icon: KeyIcon, words: "keys secrets tokens certificates passwords rotation expiry" },
    { href: "/roles", empty: "Roles and policies, and who holds them.", label: "Roles", icon: IdentificationCardIcon, words: "access policies permissions" },
    { href: "/groups", empty: "Groups of your directories, and the roles they give to their members.", label: "Groups", icon: UsersFourIcon, words: "directory teams members" },
    { href: "/resources", empty: "Buckets, databases, topics and repositories, and what can reach them.", label: "Resources", icon: StackIcon, words: "buckets databases queues repositories" },
    { href: "/changes", empty: "What was added, changed or removed between two reads, and by whom.", label: "Changes", icon: ClockCounterClockwiseIcon, words: "added removed modified history" },
  ] },
  { label: "Posture", part: "General", icon: GaugeIcon, items: [
    { href: "/posture", empty: "One score from 0 to 100, what it is made of, and what raises it most.", label: "Overview", icon: GaugeIcon, words: "ispm posture score trend" },
    { href: "/posture/scores", empty: "The score of every connection, type, identity and credential.", label: "Scores", icon: ListNumbersIcon, words: "weakest band healthy critical" },
    { href: "/controls", empty: "What every identity is measured against, and what is not met.", label: "Controls", icon: ListChecksIcon, words: "policies measures" },
    { href: "/posture/standards", empty: "How much of CIS, NIST, ISO 27001, SOC 2 and PCI DSS you meet.", label: "Compliance", icon: SealCheckIcon, words: "standards frameworks cis nist iso soc pci" },
  ] },
  { label: "Remediation", part: "General", icon: WrenchIcon, badge: "plans_review", items: [
    { href: "/findings", empty: "Everything that should be fixed, on what, and the steps that fix it.", label: "Findings", icon: WarningDiamondIcon, words: "issues problems failed posture" },
    { href: "/approvals", empty: "Fixes that wait for a second person, and approved ones that wait to be carried out.", label: "Approvals", icon: StampIcon, badge: "plans_review", words: "review approve decline" },
    { href: "/plans", empty: "Fixes for findings: written here, approved by a second person, carried out by hand and proved by the next read.", label: "Fixes", icon: WrenchIcon, words: "remediation plans guided" },
    { href: "/fixed", empty: "What was wrong and is not any more, with the read that proved it.", label: "Fixed", icon: CheckCircleIcon, words: "resolved done history closed" },
  ] },
  { label: "Access graph", part: "General", icon: GraphIcon, items: [{ href: "/graph", empty: "Who can become what, and what can reach your data.", label: "Access graph", icon: GraphIcon, words: "relationships who can reach blast radius" }] },
  { label: "Reports", part: "General", icon: FileTextIcon, items: [{ href: "/reports", label: "Reports", icon: FileTextIcon, words: "pdf excel csv export" }] },
  { label: "Genome", part: "Detection", icon: DnaIcon, badge: "anomalies", items: [{ href: "/genome", empty: "What each identity usually does, from where and when, and what does not fit. Learned in 14 days.", label: "Genome", icon: DnaIcon, words: "behaviour baseline habits fingerprint anomalies unusual drift" }] },
  { label: "Threats", part: "Detection", icon: ShieldWarningIcon, badge: "leaks", items: [
    { href: "/investigations", empty: "One place for a suspicion: who is involved, what happened and what they could reach.", label: "Threat investigation", icon: BinocularsIcon, words: "incident case timeline" },
    { href: "/exposure", empty: "Working secrets that a scanner found in source code.", label: "Credential exposure", icon: EyeSlashIcon, badge: "leaks", words: "leaks exposed secrets code scanning repositories", need: "exposure" },
  ] },
  { label: "Notifications", icon: BellIcon, items: [
    { href: "/notifications", label: "For you", icon: TrayIcon, words: "notifications inbox assigned to me tasks" },
    { href: "/notifications/alerts", empty: "What changed for the worse, as it happens.", label: "Alerts", icon: SirenIcon, badge: "alerts", words: "notifications critical" },
  ] },
  { label: "Settings", icon: GearSixIcon, part: "Low", items: [
    { href: "/integrations", label: "Integrations", icon: PlugsConnectedIcon, words: "connect platform aws entra okta kubernetes jenkins accounts" },
    { href: "/users", label: "Users", icon: UserGearIcon, words: "team access permissions", need: "users" },
    { href: "/access", label: "What roles may do", icon: UsersIcon, words: "permissions roles matrix" },
    { href: "/trusted", label: "Trusted accounts", icon: SlidersHorizontalIcon, words: "vendors partners external outside" },
    { href: "/audit", label: "Audit log", icon: ScrollIcon, words: "history who did what" },
  ] },
];
const under = (path: string, h: string) => path === h || path.startsWith(`${h}/`);
/** The tab a page belongs to: the one with the longest address that fits. */
export const itemOf = (path: string) => PLACES.flatMap((p) => p.items).flatMap((i) => [i.href, ...(i.also ?? [])].filter((h) => under(path, h)).map((h) => ({ i, n: h.length }))).sort((a, b) => b.n - a.n)[0]?.i;
export const placeOf = (path: string) => { const i = itemOf(path); return i && PLACES.find((p) => p.items.includes(i)); };
