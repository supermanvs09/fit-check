import { BinocularsIcon, GitBranchIcon, FireIcon, LightningIcon, ShieldWarningIcon, UserFocusIcon, PulseIcon, ChartDonutIcon, CheckCircleIcon, ListChecksIcon, ListNumbersIcon, StampIcon, UsersFourIcon, IdentificationCardIcon, ClockCounterClockwiseIcon, FileTextIcon, FingerprintIcon, GaugeIcon, GearSixIcon, GraphIcon, HouseIcon, KeyIcon, PlugsConnectedIcon, DnaIcon, TrayIcon, ScrollIcon, SirenIcon, StackIcon, UserGearIcon, UsersThreeIcon, WarningDiamondIcon, WrenchIcon, EyeSlashIcon, SquaresFourIcon, BuildingsIcon, LockKeyIcon, HandshakeIcon, IdentificationBadgeIcon, UserCircleIcon, type Icon } from "@phosphor-icons/react";
import type { Can, Home } from "@/lib/types";

export type Badges = Home["waiting"];
export type Part = "Today" | "Identities" | "Risks" | "Response" | "Low";
export type Item = { href: string; label: string; icon: Icon; badge?: keyof Badges; group?: string; words?: string; also?: string[]; need?: Can; empty?: string; /** Parts of the page that the search finds too. */ views?: { href: string; label: string; icon: Icon; words: string }[] };
/** `part` is where it stands in the menu: one group after the other in the order of the work, or low at the bottom. A place without one is opened from somewhere else. */
export type Place = Omit<Item, "href"> & { items: Item[]; part?: Part; /** Its pages stand in a menu of its own at the side, in groups, not in a row of tabs. */ menu?: boolean };
/** In the order of the work: what came up today, which identities there are and how they behave, what is wrong with them, and what is done about it. What the dashboard itself needs stands at the bottom. What belongs together is a tab inside one place. */
export const PLACES: Place[] = [
  { label: "Home", part: "Today", icon: HouseIcon, items: [{ href: "/home", label: "Home", icon: HouseIcon, words: "overview dashboard today" }] },
  { label: "Alerts", part: "Today", icon: SirenIcon, badge: "alerts", items: [
    { href: "/notifications/alerts", empty: "What changed for the worse, as it happens.", label: "All alerts", icon: SirenIcon, words: "notifications critical alarm" },
    { href: "/notifications", label: "For you", icon: TrayIcon, words: "notifications inbox assigned to me tasks" },
  ] },
  { label: "Inventory", part: "Identities", icon: FingerprintIcon, items: [
    { href: "/inventory", empty: "How many identities and credentials you have, of which kind, where and since when.", label: "Overview", icon: ChartDonutIcon, words: "inventory summary regions environments" },
    { href: "/identities", empty: "Roles, service accounts, applications, workloads and machines, each with its owner, its score and what it can reach.", label: "Non-human", icon: FingerprintIcon, words: "identities nhi service accounts roles applications machine discovery", also: ["/records", "/activity"] },
    { href: "/people", empty: "The people in your directories, and which machine identities they made or own.", label: "People", icon: UsersThreeIcon, words: "human users directory" },
    { href: "/credentials", empty: "Keys, tokens, secrets and certificates: how old they are, when they expire and who uses them. Never the secret itself.", label: "Credentials", icon: KeyIcon, words: "keys secrets tokens certificates passwords rotation expiry" },
    { href: "/roles", empty: "Roles and policies, and who holds them.", label: "Roles", icon: IdentificationCardIcon, words: "access policies permissions" },
    { href: "/groups", empty: "Groups of your directories, and the roles they give to their members.", label: "Groups", icon: UsersFourIcon, words: "directory teams members" },
    { href: "/resources", empty: "Buckets, databases, topics and repositories, and what can reach them.", label: "Resources", icon: StackIcon, words: "buckets databases queues repositories" },
    { href: "/changes", empty: "What was added, changed or removed between two reads, and by whom.", label: "Changes", icon: ClockCounterClockwiseIcon, words: "added removed modified history" },
  ] },
  { label: "Access graph", part: "Identities", icon: GraphIcon, items: [{ href: "/graph", empty: "Who can become what, and what can reach your data.", label: "Access graph", icon: GraphIcon, words: "relationships who can reach blast radius" }] },
  { label: "Genome", part: "Identities", icon: DnaIcon, badge: "anomalies", items: [
    { href: "/genome", empty: "What each identity usually does, from where and when, and what does not fit. Learned in about two weeks.", label: "Genome", icon: DnaIcon, words: "behaviour baseline habits fingerprint", views: [{ href: "/genome?show=unusual", label: "Unusual behaviour", icon: WarningDiamondIcon, words: "anomalies drift new country network hour" }, { href: "/genome?show=sign-ins", label: "Sign-ins and changes", icon: PulseIcon, words: "monitor entra directory failed logins events" }] },
  ] },
  { label: "Posture", part: "Risks", icon: GaugeIcon, items: [
    { href: "/posture", empty: "One score from 0 to 100, what it is made of, and what raises it most.", label: "Overview", icon: GaugeIcon, words: "ispm posture score trend" },
    { href: "/posture/scores", empty: "The score of every connection, type, identity and credential.", label: "Scores", icon: ListNumbersIcon, words: "weakest band healthy critical" },
    { href: "/guardrails", empty: "What every identity is measured against, and what is not met.", label: "Guardrails", icon: ListChecksIcon, words: "policies measures" },
  ] },
  { label: "Credential exposure", part: "Risks", icon: EyeSlashIcon, badge: "leaks", need: "exposure", items: [
    { href: "/exposure", empty: "Working secrets that a scanner found in source code.", label: "Found secrets", icon: EyeSlashIcon, badge: "leaks", words: "credential exposure leaks exposed secrets code scanning", need: "exposure" },
    { href: "/exposure/history", empty: "Secrets that were taken out of the code, but that older versions of it still show.", label: "In the history", icon: ClockCounterClockwiseIcon, words: "old commits deep scan git history secrets", need: "exposure" },
    { href: "/exposure/repositories", empty: "What the scanner reads, when it last did, and which histories it searched.", label: "Repositories", icon: GitBranchIcon, words: "github bitbucket codecommit branches scan", need: "exposure" },
  ] },
  { label: "Incident management", part: "Response", icon: ShieldWarningIcon, badge: "incidents", items: [
    { href: "/incidents", empty: "Attacks that your threat detection put together from single events, the most urgent first.", label: "Incidents", icon: ShieldWarningIcon, badge: "incidents", words: "itdr attack chain mitre priority p1 threat detection response" },
    { href: "/incidents/accounts", empty: "Every account that was part of an incident, and what still has to be done about it.", label: "Affected identities", icon: UserFocusIcon, words: "itdr compromised accounts users hosts" },
    { href: "/incidents/critical", empty: "Every single event of the highest severity, in an incident or not.", label: "Critical activity", icon: FireIcon, words: "itdr events mitre technique severity" },
    { href: "/incidents/rules", empty: "What your threat detection fired on, once for each account.", label: "Rules triggered", icon: LightningIcon, words: "itdr detections findings suppress accept" },
  ] },
  { label: "Threat investigation", part: "Response", icon: BinocularsIcon, items: [{ href: "/investigations", empty: "Add the logs of an AWS account and see whether somebody got in, how, and what they reached.", label: "Threat investigation", icon: BinocularsIcon, words: "incident case timeline cloudtrail logs aws forensics upload" }] },
  { label: "Remediation", part: "Response", icon: WrenchIcon, badge: "plans_review", items: [
    { href: "/findings", empty: "Everything that should be fixed, on what, and the steps that fix it.", label: "Findings", icon: WarningDiamondIcon, words: "issues problems failed posture" },
    { href: "/approvals", empty: "Fixes that wait for a second person, and approved ones that wait to be carried out.", label: "Approvals", icon: StampIcon, badge: "plans_review", words: "review approve decline" },
    { href: "/plans", empty: "Fixes for findings: written here, approved by a second person, carried out by hand or in one click, and proved by the next read.", label: "Fixes", icon: WrenchIcon, words: "remediation plans guided" },
    { href: "/fixed", empty: "What was wrong and is not any more, with the read that proved it.", label: "Fixed", icon: CheckCircleIcon, words: "resolved done history closed" },
  ] },
  { label: "Reports", part: "Response", icon: FileTextIcon, items: [{ href: "/reports", label: "Reports", icon: FileTextIcon, words: "pdf excel csv export" }] },
  { label: "Integrations", part: "Low", icon: PlugsConnectedIcon, items: [{ href: "/integrations", label: "Integrations", icon: PlugsConnectedIcon, words: "connect platform aws entra okta kubernetes jenkins accounts" }] },
  { label: "Settings", icon: GearSixIcon, part: "Low", menu: true, items: [
    { href: "/settings", label: "Overview", icon: SquaresFourIcon, words: "settings workspace recommendations" },
    { href: "/settings/general", group: "Workspace", label: "General", icon: BuildingsIcon, words: "settings workspace name organisation tenant" },
    { href: "/settings/security", group: "Workspace", label: "Sign-in and security", icon: LockKeyIcon, words: "settings second step mfa password session sso policy" },
    { href: "/users", group: "Access", label: "Users", icon: UserGearIcon, words: "team access permissions", need: "users" },
    { href: "/access", group: "Access", label: "Roles", icon: IdentificationBadgeIcon, words: "permissions what roles may do matrix" },
    { href: "/trusted", group: "Access", label: "Trusted accounts", icon: HandshakeIcon, words: "vendors partners external outside" },
    { href: "/audit", group: "Records", label: "Audit log", icon: ScrollIcon, words: "history who did what" },
    { href: "/account", group: "You", label: "Your account", icon: UserCircleIcon, words: "profile password second step browsers look dark light" },
  ] },
];
const under = (path: string, h: string) => path === h || path.startsWith(`${h}/`);
/** The tab a page belongs to: the one with the longest address that fits. */
export const itemOf = (path: string) => PLACES.flatMap((p) => p.items).flatMap((i) => [i.href, ...(i.also ?? [])].filter((h) => under(path, h)).map((h) => ({ i, n: h.length }))).sort((a, b) => b.n - a.n)[0]?.i;
export const placeOf = (path: string) => { const i = itemOf(path); return i && PLACES.find((p) => p.items.includes(i)); };
