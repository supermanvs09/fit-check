"use client";
import { GaugeIcon, PlugsConnectedIcon, SirenIcon, SunHorizonIcon, WrenchIcon, type Icon } from "@phosphor-icons/react";
import { ChevronDown } from "lucide-react";
import Link from "next/link";
import type { Band, Sev } from "@/lib/types";
import { BandBadge, Severity } from "@/components/labels";
import { Page, Panel, Tile } from "@/components/ui";

const A = ({ href, children }: { href: string; children: React.ReactNode }) => <Link href={href} className="text-brand-ink underline">{children}</Link>;
const QA: [string, [string, React.ReactNode][]][] = [
  ["Your day", [
    ["What should I do each morning?", <>Open <A href="/home">Home</A>. What needs you stands at the top: a fix to approve, a fix to carry out, an alert to look at. The list beside it shows the few fixes that raise the score most.</>],
    ["I only want to look around", <>Before the first platform is connected, <A href="/home">Home</A> offers an example company with one click. It is a separate workspace: nothing in it touches your own, and you can remove it again.</>],
    ["What is a non-human identity?", "Anything that signs in without being a person: a service account, a cloud role, an application, a pipeline, a bot, and the keys, tokens, secrets and certificates they use."],
  ]],
  ["The score", [
    ["How is the score worked out?", "Each identity and each credential starts at 100. A guardrail that is not met takes points away: 30 if it is critical, 16 if high, 9 if medium, 4 if low. The score of a platform, a type or the whole company is the average over what is in it. People are listed, but they get no score."],
    ["What do the words mean?", "Healthy is 80 and above, fair is 60 to 79, poor is 40 to 59, and critical is below 40."],
    ["Why did a score change?", <>Each record says so under Score. For the whole company, <A href="/posture">Posture</A> lists what went down and what went up.</>],
    ["A guardrail does not fit us", <>Administrators and operators can switch it off under <A href="/guardrails">Guardrails</A>, which opens from Posture, with a reason. For a single case, open the finding and accept the risk or pause it until a day you choose.</>],
  ]],
  ["Fixing", [
    ["Does this product change anything on our platforms?", <>Not by reading. Two ways lead to a fix. A guided fix holds the steps and commands, and a person carries them out. A one-click fix makes one small change itself, and only where an administrator switched that on for the connection.</>],
    ["What can be fixed in one click?", <>Findings with a lightning sign, on AWS, Entra ID, Okta, Kubernetes, PostgreSQL, Vault, RabbitMQ and Kong. Before anything runs you see what changes, what may stop and whether it can be taken back. The <A href="/integrations?view=all">catalogue</A> lists every change for each platform.</>],
    ["Can a one-click fix be taken back?", "Yes, unless the preview says otherwise. Open the fix and choose Undo. What was there before is kept for that. A removed secret cannot come back."],
    ["Who approves a fix?", <>Somebody other than the writer. How many approvals are needed is set for each connection, by risk, under <A href="/integrations">Integrations</A>, One-click fixes.</>],
    ["When does a finding count as fixed?", "When the next complete read of the platform shows that it is gone. If it is still there, the fix comes back."],
  ]],
  ["Reading platforms", [
    ["Which platforms can be connected?", <>See <A href="/integrations?view=all">the catalogue under Integrations</A>. Kubernetes, Jenkins, Kong, Vault, PostgreSQL and RabbitMQ are read by this server. AWS, Entra ID, Okta, PingOne, GitHub and Kafka are read by the separate collector.</>],
    ["Where do our keys for the platforms go?", "Nowhere in here. A connection holds only the name of a variable, a file or a path in your secret store. The value of a secret found on a platform is never read or stored either."],
    ["A connection cannot be read. Is everything gone?", "No. What was read last stays, and nothing counts as removed until a read was complete. The connection says what went wrong, and Test shows at which step."],
  ]],
  ["Genome and threats", [
    ["How does it know what is unusual?", <>First it learns which actions, networks, countries and hours are normal for an identity, for about 14 days. After that, everything that does not fit is shown under <A href="/genome?show=unusual">Unusual behaviour</A>. If you say it was expected, it is not shown again.</>],
    ["Where do exposed secrets come from?", "From the scanner of your source code. It delivers where a secret was found and whether it still works. Only administrators see this list."],
  ]],
];
const SIGNS: [icon: Icon, hue: number][] = [[SunHorizonIcon, 62], [GaugeIcon, 145], [WrenchIcon, 262], [PlugsConnectedIcon, 185], [SirenIcon, 25]];
const KEYS: [string, string[]][] = [["Find anything", ["Ctrl", "K"]], ["Next in the list on Home", ["J"]], ["The one before", ["K"]], ["Close a drawer or dialog", ["Esc"]]];
const BANDS: [Band, string][] = [["healthy", "80 to 100"], ["fair", "60 to 79"], ["poor", "40 to 59"], ["critical", "Below 40"]];
const COST: [Sev, number][] = [["critical", 30], ["high", 16], ["medium", 9], ["low", 4]];
const Key = ({ children }: { children: string }) => <kbd className="rounded-sm border bg-surface px-1.5 py-0.5 text-xs font-medium text-ink-2 shadow-btn">{children}</kbd>;
export default function Help() {
  return (
    <Page wide title="How this works" about="Short answers, and what the colours mean.">
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-5">{QA.map(([t, list], i) => (
          <section key={t} aria-labelledby={`h${i}`} className="overflow-hidden rounded-lg border bg-surface">
            <div className="flex items-center gap-3 border-b px-5 py-4"><Tile icon={SIGNS[i][0]} hue={SIGNS[i][1]} className="size-8" /><h2 id={`h${i}`} className="text-md">{t}</h2></div>
            <div className="divide-y">{list.map(([q, a]) => <details key={q} name="help" className="group"><summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-3.5 font-medium hover:bg-soft [&::-webkit-details-marker]:hidden">{q}<ChevronDown aria-hidden className="size-4 shrink-0 text-ink-3 transition-transform group-open:rotate-180" /></summary><p className="max-w-prose px-5 pb-5 text-ink-2">{a}</p></details>)}</div>
          </section>))}
        </div>
        <div className="space-y-5 lg:sticky lg:top-0">
          <Panel title="The score"><dl className="space-y-3">{BANDS.map(([b, n]) => <div key={b} className="flex justify-between gap-3"><dt><BandBadge value={b} /></dt><dd className="num text-ink-2">{n}</dd></div>)}</dl></Panel>
          <Panel title="What a finding costs"><dl className="space-y-3">{COST.map(([s, n]) => <div key={s} className="flex justify-between gap-3"><dt><Severity value={s} /></dt><dd className="num text-ink-2">{n} points</dd></div>)}</dl></Panel>
          <Panel title="Keys"><dl className="space-y-3">{KEYS.map(([w, k]) => <div key={w} className="flex justify-between gap-3"><dt>{w}</dt><dd className="flex gap-1">{k.map((x) => <Key key={x}>{x}</Key>)}</dd></div>)}</dl></Panel>
        </div>
      </div>
    </Page>
  );
}
