import { BinocularsIcon, ChartDonutIcon, CalendarCheckIcon, ChartLineUpIcon, CheckCircleIcon, ListChecksIcon, ListNumbersIcon, SealCheckIcon, StampIcon, UsersFourIcon, IdentificationCardIcon, ClockCounterClockwiseIcon, FileTextIcon, FingerprintIcon, GaugeIcon, GearSixIcon, GraphIcon, HouseIcon, KeyIcon, PlugsConnectedIcon, PulseIcon, ScrollIcon, SirenIcon, SlidersHorizontalIcon, StackIcon, UserGearIcon, UsersThreeIcon, WarningDiamondIcon, WrenchIcon, EyeSlashIcon, UsersIcon, type Icon } from "@phosphor-icons/react";
import type { Can, Home } from "@/lib/types";

export type Badges = Home["waiting"];
export type Item = { href: string; label: string; icon: Icon; badge?: keyof Badges; words?: string; also?: string[]; need?: Can; empty?: string };
export type Place = Omit<Item, "href"> & { items: Item[]; low?: boolean };
/** Seven places for the work, and settings at the bottom. Everything else is a tab inside them. */
export const PLACES: Place[] = [
  { label: "Home", icon: HouseIcon, items: [{ href: "/home", label: "Home", icon: HouseIcon, words: "overview dashboard today" }] },
  { label: "Inventory", icon: FingerprintIcon, items: [
    { href: "/inventory", empty: "How many identities and credentials you have, of which kind, where and since when.", label: "Overview", icon: ChartDonutIcon, words: "inventory summary regions environments" },
    { href: "/identities", empty: "Roles, service accounts, applications, workloads and machines, each with its owner, its score and what it can reach.", label: "Non-human", icon: FingerprintIcon, words: "identities nhi service accounts roles applications machine discovery", also: ["/records"] },
    { href: "/people", empty: "The people in your directories, and which machine identities they made or own.", label: "People", icon: UsersThreeIcon, words: "human users directory" },
    { href: "/credentials", empty: "Keys, tokens, secrets and certificates: how old they are, when they expire and who uses them. Never the secret itself.", label: "Credentials", icon: KeyIcon, words: "keys secrets tokens certificates passwords rotation expiry" },
    { href: "/roles", empty: "Roles and policies, and who holds them.", label: "Roles", icon: IdentificationCardIcon, words: "access policies permissions" },
    { href: "/groups", empty: "Groups of your directories, and the roles they give to their members.", label: "Groups", icon: UsersFourIcon, words: "directory teams members" },
    { href: "/resources", empty: "Buckets, databases, topics and repositories, and what can reach them.", label: "Resources", icon: StackIcon, words: "buckets databases queues repositories" },
    { href: "/changes", empty: "What was added, changed or removed between two reads, and by whom.", label: "Changes", icon: ClockCounterClockwiseIcon, words: "added removed modified history" },
  ] },
  { label: "Posture", icon: GaugeIcon, items: [
    { href: "/posture", empty: "One score from 0 to 100, what it is made of, and what raises it most.", label: "Overview", icon: GaugeIcon, words: "ispm posture score trend" },
    { href: "/posture/scores", empty: "The score of every connection, type, identity and credential.", label: "Scores", icon: ListNumbersIcon, words: "weakest band healthy critical" },
    { href: "/controls", empty: "What every identity is measured against, and what is not met.", label: "Controls", icon: ListChecksIcon, words: "policies measures" },
    { href: "/posture/standards", empty: "How much of CIS, NIST, ISO 27001, SOC 2 and PCI DSS you meet.", label: "Standards", icon: SealCheckIcon, words: "compliance frameworks cis nist iso soc pci" },
    { href: "/posture/assessments", empty: "Every assessment so far, with its score.", label: "Assessments", icon: CalendarCheckIcon, words: "history scans past" },
  ] },
  { label: "Threats", icon: SirenIcon, badge: "alerts", items: [
    { href: "/alerts", empty: "What changed for the worse, as it happens.", label: "Alerts", icon: SirenIcon, badge: "alerts", words: "notifications critical" },
    { href: "/behaviour", empty: "What each identity usually does, and what is unusual for it.", label: "Behaviour", icon: PulseIcon, badge: "anomalies", words: "genome baseline anomalies unusual" },
    { href: "/activity", empty: "Every call these identities make: what, from where, and whether it was allowed.", label: "Activity", icon: ChartLineUpIcon, words: "logs events calls" },
    { href: "/exposure", empty: "Working secrets that a scanner found in source code.", label: "Exposed secrets", icon: EyeSlashIcon, badge: "leaks", words: "leaks credential exposure repositories code scanning", need: "exposure" },
    { href: "/investigations", label: "Investigations", icon: BinocularsIcon, words: "incident threat case timeline" },
  ] },
  { label: "Remediation", icon: WrenchIcon, badge: "plans_review", items: [
    { href: "/findings", empty: "Everything that should be fixed, on what, and the steps that fix it.", label: "Findings", icon: WarningDiamondIcon, words: "issues problems failed posture" },
    { href: "/approvals", empty: "Fixes that wait for a second person, and approved ones that wait to be carried out.", label: "Approvals", icon: StampIcon, badge: "plans_review", words: "review approve decline" },
    { href: "/plans", empty: "Fixes for findings: written here, approved by a second person, carried out by hand and proved by the next read.", label: "Fixes", icon: WrenchIcon, words: "remediation plans guided" },
    { href: "/fixed", empty: "What was wrong and is not any more, with the read that proved it.", label: "Fixed", icon: CheckCircleIcon, words: "resolved done history closed" },
  ] },
  { label: "Access graph", icon: GraphIcon, items: [{ href: "/graph", empty: "Who can become what, and what can reach your data.", label: "Access graph", icon: GraphIcon, words: "relationships who can reach blast radius" }] },
  { label: "Reports", icon: FileTextIcon, items: [{ href: "/reports", label: "Reports", icon: FileTextIcon, words: "pdf excel csv export" }] },
  { label: "Settings", icon: GearSixIcon, low: true, items: [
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
