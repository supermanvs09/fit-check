"use client";
import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { Emblem } from "./brand";
import { Score, Severity } from "./labels";
import { Tip } from "./ui";

type Lost = [check: string, severity: string, points: number];
type Chapter = { tab: string; picture: string; about: string; key: string; name: string; type: string; line: string; score: number; grade: string; lost: Lost[] };
/** Three places of the product, each with one identity of the example company. A test holds its score and findings against what the checks give. */
const SHOWN: Chapter[] = [
  { tab: "Posture", picture: "posture", about: "The posture page: a score of 85 out of 100 as a half circle, and how it went over 30 days.", key: "aws", name: "github-actions-deploy", type: "aws_iam_role", line: "Example, IAM role in AWS", score: 54, grade: "E", lost: [["Can give itself more rights", "critical", 30], ["Federation accepts any subject", "high", 16]] },
  { tab: "Inventory", picture: "inventory", about: "The list of identities: roles, apps and service accounts with their score and their owner.", key: "okta", name: "helpdesk-automation", type: "okta_service_app", line: "Example, service app in Okta", score: 52, grade: "E", lost: [["Can give itself more rights", "critical", 30], ["Not used for 90 days", "medium", 9], ["Has no owner", "medium", 9]] },
  { tab: "Access graph", picture: "graph", about: "The access graph: one deployment user, its keys, and the databases and buckets it can reach.", key: "aws", name: "svc-jenkins-deploy", type: "aws_iam_user", line: "Example, IAM user in AWS", score: 71, grade: "C", lost: [["Can read every secret", "high", 16], ["Holds rights it has not used for 90 days", "medium", 9], ["Has more than one active key", "low", 4]] },
];
export const WATCHED = [["aws", "Amazon Web Services"], ["entra", "Microsoft Entra ID"], ["kubernetes", "Kubernetes"], ["github", "GitHub"], ["jenkins", "Jenkins"], ["okta", "Okta"], ["vault", "HashiCorp Vault"], ["kong", "Kong Gateway"], ["kafka", "Apache Kafka"], ["rabbitmq", "RabbitMQ"], ["postgres", "PostgreSQL"], ["ping", "PingOne"]] as const;

/** The D of the logo, as large as the panel, in three flat tones of its own blue. */
const Letter = () => (
  <svg viewBox="0 0 736 768" aria-hidden className="pointer-events-none absolute -right-[16%] -top-[22%] h-[118%]">
    <path d="M208 0H270C540 0 708 160 708 370C708 470 680 555 628 622L546 512C566 475 575 430 575 385C575 215 460 118 295 118ZM0 0L132 178V650C270 660 370 648 452 604L527 707C470 745 400 768 330 768H0Z" fill="var(--door-2)" />
    <path d="M0 0H163L736 768H573Z" fill="var(--door-3)" />
  </svg>
);
/** The product itself, on the colour of the brand. The three places follow each other once, until somebody picks one. */
export function Showcase() {
  const [at, setAt] = useState(0), [own, setOwn] = useState(true), s = SHOWN[at];
  // eslint-disable-next-line react-hooks/set-state-in-effect -- only the browser knows whether somebody wants no movement
  useEffect(() => { if (!matchMedia("(prefers-reduced-motion: reduce)").matches) setOwn(false); }, []);
  const next = () => { setAt((at + 1) % SHOWN.length); if (at === SHOWN.length - 1) setOwn(true); };
  return (
    <aside aria-label="A look inside" className="door group/door relative flex flex-col overflow-hidden rounded-2xl text-white max-xl:hidden">
      <Letter />
      <div className="relative px-14 pt-[clamp(2.25rem,6.5dvh,4rem)]">
        <p className="max-w-[17ch] text-[clamp(2.5rem,3.3vw,3.5rem)] font-medium leading-[1.08] tracking-[-0.03em]">Every machine identity, in one place.</p>
        <div className="mt-8 flex items-start justify-between gap-6">
          <div role="group" aria-label="Places of the product" className="flex gap-7">
            {SHOWN.map((c, i) => (
              <button key={c.tab} type="button" aria-pressed={i === at} onClick={() => { setAt(i); setOwn(true); }} className={cn("relative whitespace-nowrap pb-3 text-md font-medium transition-colors", i === at ? "text-white" : "text-white/65 hover:text-white")}>
                {c.tab}
                <span aria-hidden className={cn("absolute inset-x-0 bottom-0 h-0.5 rounded-full transition-colors", i === at && !own ? "bg-white/25" : i === at ? "bg-white" : "bg-transparent")}>{i === at && !own && <span onAnimationEnd={next} className="turn block h-full origin-left rounded-full bg-white group-hover/door:[animation-play-state:paused]" />}</span>
              </button>
            ))}
          </div>
          <ul aria-label="Platforms it reads" className="flex gap-1">{WATCHED.map(([k, name]) => <li key={k}><Tip text={name}><span role="img" aria-label={name} className="block transition-transform duration-200 hover:-translate-y-0.5"><Emblem name={k} className="size-6 rounded-[7px] border-0 min-[1400px]:size-7" /></span></Tip></li>)}</ul>
        </div>
      </div>
      <div className="relative ml-14 mt-7 min-h-0 flex-1 basis-72">
        <div className="absolute left-0 top-0 h-[calc(100%+2rem)] w-[max(62rem,118%)] overflow-hidden rounded-tl-[18px] border-l border-t border-white/20 bg-frame shadow-[0_30px_80px_-20px_rgb(0_0_0/0.55)]">
          {["light", "dark"].map((m) => <img key={s.picture + m} src={`/door/${s.picture}-${m}.webp`} alt={s.about} width={2720} height={1920} loading="lazy" draggable={false} className={cn("fade-in w-full", m === "light" ? "dark:hidden" : "hidden dark:block")} />) /* eslint-disable-line @next/next/no-img-element -- a picture from our own server */}
        </div>
        <div key={s.name} className={cn("pop-in absolute bottom-8 w-[22.75rem] rounded-xl border bg-surface px-5 pb-2.5 pt-4 [@media(max-height:820px)]:bottom-5 text-ink shadow-pop", s.picture === "graph" ? "left-4" : "right-8")}>
          <div className="flex items-center gap-3"><Emblem name={s.key} type={s.type} className="size-10" /><div className="min-w-0 flex-1"><p className="truncate text-md font-medium">{s.name}</p><p className="truncate text-sm text-ink-2">{s.line}</p></div><Score value={s.score} big className="text-md font-medium" /></div>
          <ul className="mt-3.5 divide-y border-t">{s.lost.map(([what, how, points]) => <li key={what} className="flex h-10 items-center gap-2.5 [@media(max-height:820px)]:border-0 [@media(max-height:820px)]:not-first:hidden"><Severity value={how} bare /><span className="min-w-0 flex-1 truncate">{what}</span><span className="num text-ink-2">−{points}</span></li>)}</ul>
        </div>
      </div>
    </aside>
  );
}
