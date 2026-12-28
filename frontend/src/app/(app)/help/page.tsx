import Link from "next/link";
import { Page, Panel } from "@/components/ui";

const A = ({ href, children }: { href: string; children: React.ReactNode }) => <Link href={href} className="text-brand-ink underline">{children}</Link>;
const QA: [string, [string, React.ReactNode][]][] = [
  ["Your day", [
    ["What should I do each morning?", <>Open <A href="/home">Home</A>. What needs you stands at the top: a fix to approve, a fix to carry out, an alert to look at. The list beside it shows the few fixes that raise the score most.</>],
    ["What is a non-human identity?", "Anything that signs in without being a person: a service account, a cloud role, an application, a pipeline, a bot, and the keys, tokens, secrets and certificates they use."],
  ]],
  ["The score", [
    ["How is the score worked out?", "Each identity and each credential starts at 100. A failed check takes points away: 30 if it is critical, 16 if high, 9 if medium, 4 if low. The score of a platform, a type or the whole company is the average over what is in it. People are listed, but they get no score."],
    ["What do the words mean?", "Healthy is 80 and above, fair is 60 to 79, poor is 40 to 59, and critical is below 40."],
    ["Why did a score change?", <>Each record says so under Score. For the whole company, open <A href="/posture?tab=moved">Posture</A>, then What moved.</>],
    ["A check does not fit us", <>Administrators and operators can switch it off under <A href="/checks">Checks</A>, with a reason. For a single case, open the finding and accept the risk or pause it until a day you choose.</>],
  ]],
  ["Fixing", [
    ["Does this product change anything on our platforms?", "No. It reads. A fix holds the steps and commands, and a person carries them out."],
    ["Who approves a fix?", <>Somebody other than the writer. How many approvals are needed is set for each connection, by risk, under <A href="/integrations">Integrations</A>.</>],
    ["When does a finding count as fixed?", "When the next complete read of the platform shows that it is gone. If it is still there, the fix comes back."],
  ]],
  ["Reading platforms", [
    ["Which platforms can be connected?", <>See <A href="/integrations?tab=all">Integrations, Platforms</A>. Kubernetes, Jenkins, Kong, Vault, PostgreSQL and RabbitMQ are read by this server. AWS, Entra ID, Okta, PingOne, GitHub and Kafka are read by the separate collector.</>],
    ["Where do our keys for the platforms go?", "Nowhere in here. A connection holds only the name of a variable, a file or a path in your secret store. The value of a secret found on a platform is never read or stored either."],
    ["A connection cannot be read. Is everything gone?", "No. What was read last stays, and nothing counts as removed until a read was complete. The connection says what went wrong, and Test shows at which step."],
  ]],
  ["Threats", [
    ["How does it know what is unusual?", <>For 14 days it learns which actions, networks, countries and hours are normal for an identity. After that, everything new is shown under <A href="/behaviour">Behaviour</A>. If you say it was expected, it is not reported again.</>],
    ["Where do exposed secrets come from?", "From the scanner of your source code. It delivers where a secret was found and whether it still works. Only administrators see this list."],
  ]],
];
export default function Help() {
  return <Page title="How this works"><div className="max-w-3xl space-y-5">{QA.map(([t, list]) => <Panel key={t} title={t}><div className="-my-3 divide-y">{list.map(([q, a]) => <details key={q} className="group py-3"><summary className="cursor-pointer font-medium marker:text-ink-3">{q}</summary><p className="mt-1.5 max-w-prose pl-4 text-ink-2">{a}</p></details>)}</div></Panel>)}<p className="text-ink-2">Press <kbd className="rounded border bg-surface px-1.5 font-mono text-sm">Ctrl K</kbd> anywhere to find identities, secrets, checks and pages.</p></div></Page>;
}
