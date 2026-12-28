import { PlatformMark } from "./brand";
import { Logo } from "./mark";

const SHOWN: [string, string, string][] = [["aws", "Amazon Web Services", "Roles, workloads, access keys and trust"], ["entra", "Microsoft Entra ID", "App registrations, managed identities and secrets"], ["kubernetes", "Kubernetes", "Service accounts, bindings and pods"], ["github", "GitHub", "Apps, workflows, tokens and deploy keys"], ["jenkins", "Jenkins", "Pipelines and stored credentials"]];
const MORE = ["okta", "vault", "kong", "kafka", "rabbitmq", "postgres", "ping"];
/** Frame for pages outside the workspace: the way in, and on wide screens what is watched behind it. */
export function Gate({ title, about, children }: { title: string; about?: React.ReactNode; children: React.ReactNode }) {
  return (
    <main className="grid min-h-dvh gap-3 p-2.5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <div className="flex flex-col rounded-2xl border bg-surface px-5 py-7 md:px-10">
        <Logo className="h-11 w-[199px]" />
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
          <h1 className="text-2xl">{title}</h1>
          {about && <div className="mt-1.5 text-ink-2">{about}</div>}
          <div className="mt-7">{children}</div>
        </div>
      </div>
      <aside aria-label="What is watched" className="flex flex-col justify-center rounded-2xl border bg-side p-14 max-lg:hidden">
        <p className="max-w-[22ch] text-[2.25rem] font-medium leading-[2.75rem] tracking-[-0.022em] text-balance">Every machine identity, on every platform, in one place.</p>
        <ul className="mt-10 max-w-md divide-y rounded-xl border bg-surface px-5">
          {SHOWN.map(([k, name, does]) => <li key={k} className="flex items-center gap-4 py-4"><Tile name={k} /><span className="min-w-0"><span className="block text-md font-medium">{name}</span><span className="block text-ink-2">{does}</span></span></li>)}
          <li className="flex items-center gap-2 py-4">{MORE.map((k) => <Tile key={k} name={k} small />)}</li>
        </ul>
      </aside>
    </main>
  );
}
const Tile = ({ name, small }: { name: string; small?: boolean }) => <span aria-hidden className={`grid shrink-0 place-items-center rounded-md border bg-white text-[#111318] shadow-btn ${small ? "size-9" : "size-10"}`}><PlatformMark name={name} className="size-[56%]" /></span>;
