import { BinocularsIcon, ChartDonutIcon, CheckCircleIcon, ListChecksIcon, ListNumbersIcon, StampIcon, UsersFourIcon, IdentificationCardIcon, ClockCounterClockwiseIcon, FileTextIcon, FingerprintIcon, GaugeIcon, GearSixIcon, GraphIcon, HouseIcon, KeyIcon, PlugsConnectedIcon, DnaIcon, BellIcon, TrayIcon, ScrollIcon, ShieldWarningIcon, SirenIcon, StackIcon, UserGearIcon, UsersThreeIcon, WarningDiamondIcon, WrenchIcon, EyeSlashIcon, SquaresFourIcon, BuildingsIcon, LockKeyIcon, HandshakeIcon, IdentificationBadgeIcon, UserCircleIcon, type Icon } from "@phosphor-icons/react";
import type { Can, Home } from "@/lib/types";

export type Badges = Home["waiting"];
export type Item = { href: string; label: string; icon: Icon; badge?: keyof Badges; group?: string; words?: string; also?: string[]; need?: Can; empty?: string };
/** `part` is where it stands in the menu: with the work, or low at the bottom. A place without one is opened from somewhere else. */
export type Place = Omit<Item, "href"> & { items: Item[]; part?: "Work" | "Low"; /** Its pages stand in a menu of its own at the side, in groups, not in a row of tabs. */ menu?: boolean };
/** One list in the order of the work: what there is, what is wrong with it, what looks suspicious, fix it, report it. Settings stand at the bottom. What belongs together is a tab inside one place. */
export const PLACES: Place[] = [
  { label: "Home", part: "Work", icon: HouseIcon, items: [{ href: "/home", label: "Home", icon: HouseIcon, words: "overview dashboard today" }] },
  { label: "Inventory", part: "Work", icon: FingerprintIcon, items: [
    { href: "/inventory", empty: "How many identities and credentials you have, of which kind, where and since when.", label: "Overview", icon: ChartDonutIcon, words: "inventory summary regions environments" },
    { href: "/identities", empty: "Roles, service accounts, applications, workloads and machines, each with its owner, its score and what it can reach.", label: "Non-human", icon: FingerprintIcon, words: "identities nhi service accounts roles applications machine discovery", also: ["/records", "/activity"] },
    { href: "/people", empty: "The people in your directories, and which machine identities they made or own.", label: "People", icon: UsersThreeIcon, words: "human users directory" },
    { href: "/credentials", empty: "Keys, tokens, secrets and certificates: how old they are, when they expire and who uses them. Never the secret itself.", label: "Credentials", icon: KeyIcon, words: "keys secrets tokens certificates passwords rotation expiry" },
    { href: "/roles", empty: "Roles and policies, and who holds them.", label: "Roles", icon: IdentificationCardIcon, words: "access policies permissions" },
    { href: "/groups", empty: "Groups of your directories, and the roles they give to their members.", label: "Groups", icon: UsersFourIcon, words: "directory teams members" },
    { href: "/resources", empty: "Buckets, databases, topics and repositories, and what can reach them.", label: "Resources", icon: StackIcon, words: "buckets databases queues repositories" },
    { href: "/changes", empty: "What was added, changed or removed between two reads, and by whom.", label: "Changes", icon: ClockCounterClockwiseIcon, words: "added removed modified history" },
  ] },
  { label: "Access graph", part: "Work", icon: GraphIcon, items: [{ href: "/graph", empty: "Who can become what, and what can reach your data.", label: "Access graph", icon: GraphIcon, words: "relationships who can reach blast radius" }] },
  { label: "Posture", part: "Work", icon: GaugeIcon, items: [
    { href: "/posture", empty: "One score from 0 to 100, what it is made of, and what raises it most.", label: "Overview", icon: GaugeIcon, words: "ispm posture score trend" },
    { href: "/posture/scores", empty: "The score of every connection, type, identity and credential.", label: "Scores", icon: ListNumbersIcon, words: "weakest band healthy critical" },
    { href: "/guardrails", empty: "What every identity is measured against, and what is not met.", label: "Guardrails", icon: ListChecksIcon, words: "policies measures" },
  ] },
  { label: "Genome", part: "Work", icon: DnaIcon, badge: "anomalies", items: [{ href: "/genome", empty: "What each identity usually does, from where and when, and what does not fit. Learned in 14 days.", label: "Genome", icon: DnaIcon, words: "behaviour baseline habits fingerprint anomalies unusual drift" }] },
  { label: "Threats", part: "Work", icon: ShieldWarningIcon, badge: "leaks", items: [
    { href: "/investigations", empty: "One place for a suspicion: who is involved, what happened and what they could reach.", label: "Threat investigation", icon: BinocularsIcon, words: "incident case timeline" },
    { href: "/exposure", empty: "Working secrets that a scanner found in source code.", label: "Credential exposure", icon: EyeSlashIcon, badge: "leaks", words: "leaks exposed secrets code scanning repositories", need: "exposure" },
  ] },
  { label: "Remediation", part: "Work", icon: WrenchIcon, badge: "plans_review", items: [
    { href: "/findings", empty: "Everything that should be fixed, on what, and the steps that fix it.", label: "Findings", icon: WarningDiamondIcon, words: "issues problems failed posture" },
    { href: "/approvals", empty: "Fixes that wait for a second person, and approved ones that wait to be carried out.", label: "Approvals", icon: StampIcon, badge: "plans_review", words: "review approve decline" },
    { href: "/plans", empty: "Fixes for findings: written here, approved by a second person, carried out by hand or in one click, and proved by the next read.", label: "Fixes", icon: WrenchIcon, words: "remediation plans guided" },
    { href: "/fixed", empty: "What was wrong and is not any more, with the read that proved it.", label: "Fixed", icon: CheckCircleIcon, words: "resolved done history closed" },
  ] },
  { label: "Reports", part: "Work", icon: FileTextIcon, items: [{ href: "/reports", label: "Reports", icon: FileTextIcon, words: "pdf excel csv export" }] },
  { label: "Notifications", icon: BellIcon, items: [
    { href: "/notifications", label: "For you", icon: TrayIcon, words: "notifications inbox assigned to me tasks" },
    { href: "/notifications/alerts", empty: "What changed for the worse, as it happens.", label: "Alerts", icon: SirenIcon, badge: "alerts", words: "notifications critical" },
  ] },
  { label: "Settings", icon: GearSixIcon, part: "Low", menu: true, items: [
    { href: "/settings", label: "Overview", icon: SquaresFourIcon, words: "settings workspace recommendations" },
    { href: "/settings/general", group: "Workspace", label: "General", icon: BuildingsIcon, words: "settings workspace name organisation tenant" },
    { href: "/settings/security", group: "Workspace", label: "Sign-in and security", icon: LockKeyIcon, words: "settings second step mfa password session sso policy" },
    { href: "/integrations", group: "Platforms", label: "Integrations", icon: PlugsConnectedIcon, words: "connect platform aws entra okta kubernetes jenkins accounts" },
    { href: "/trusted", group: "Platforms", label: "Trusted accounts", icon: HandshakeIcon, words: "vendors partners external outside" },
    { href: "/users", group: "People", label: "Users", icon: UserGearIcon, words: "team access permissions", need: "users" },
    { href: "/access", group: "People", label: "Roles", icon: IdentificationBadgeIcon, words: "permissions what roles may do matrix" },
    { href: "/audit", group: "Records", label: "Audit log", icon: ScrollIcon, words: "history who did what" },
    { href: "/account", group: "You", label: "Your account", icon: UserCircleIcon, words: "profile password second step browsers look dark light" },
  ] },
];
const under = (path: string, h: string) => path === h || path.startsWith(`${h}/`);
/** The tab a page belongs to: the one with the longest address that fits. */
export const itemOf = (path: string) => PLACES.flatMap((p) => p.items).flatMap((i) => [i.href, ...(i.also ?? [])].filter((h) => under(path, h)).map((h) => ({ i, n: h.length }))).sort((a, b) => b.n - a.n)[0]?.i;
export const placeOf = (path: string) => { const i = itemOf(path); return i && PLACES.find((p) => p.items.includes(i)); };
