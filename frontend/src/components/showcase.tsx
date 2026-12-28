"use client";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { Emblem } from "./brand";
import { Gauge } from "./gauge";
import { Owner, Severity } from "./labels";
import { Tip } from "./ui";

type Lost = [check: string, severity: string, points: number];
type Shown = { key: string; platform: string; name: string; type: string; kind: string; owner?: string; score: number; grade: string; lost: Lost[]; near: [name: string, type: string][] };
/** One identity per platform out of the example company, with the score and the findings the checks gave it (backend/internal/example). */
const SHOWN: Shown[] = [
  { key: "aws", platform: "Amazon Web Services", name: "github-actions-deploy", type: "aws_iam_role", kind: "IAM role", owner: "Platform", score: 54, grade: "E", lost: [["Can give itself more rights", "critical", 30], ["Federation accepts any subject", "high", 16]], near: [["orders-db", "aws_rds_instance"], ["payments", "aws_dynamodb_table"], ["aster-backups", "aws_s3_bucket"]] },
  { key: "entra", platform: "Microsoft Entra ID", name: "customer-portal", type: "entra_app_registration", kind: "App registration", owner: "Storefront", score: 71, grade: "C", lost: [["Can read every secret", "high", 16], ["Accepts sign-ins from every company", "medium", 9], ["Has more than one active key", "low", 4]], near: [["kv-aster-prod", "azure_key_vault"], ["stasterreports", "azure_storage_account"]] },
  { key: "kubernetes", platform: "Kubernetes", name: "default", type: "k8s_service_account", kind: "Service account", owner: "Logistics", score: 68, grade: "D", lost: [["Can read every secret", "high", 16], ["Default account with extra rights", "high", 16]], near: [["stock-sync", "k8s_workload"], ["price-import", "k8s_workload"], ["shop", "k8s_namespace"]] },
  { key: "github", platform: "GitHub", name: "code-review-assistant", type: "github_app", kind: "GitHub App", score: 61, grade: "D", lost: [["Can give itself more rights", "critical", 30], ["Has no owner", "medium", 9]], near: [["payments", "github_repository"], ["infra", "github_repository"], ["web", "github_repository"]] },
  { key: "jenkins", platform: "Jenkins", name: "release-bot", type: "jenkins_user", kind: "User", owner: "Platform", score: 84, grade: "B", lost: [["Can read every secret", "high", 16]], near: [["payments-release", "jenkins_pipeline"], ["infra-apply", "jenkins_pipeline"]] },
  { key: "okta", platform: "Okta", name: "helpdesk-automation", type: "okta_service_app", kind: "Service app", score: 52, grade: "E", lost: [["Can give itself more rights", "critical", 30], ["Not used for 90 days", "medium", 9], ["Has no owner", "medium", 9]], near: [] },
  { key: "vault", platform: "HashiCorp Vault", name: "ops-automation", type: "vault_approle", kind: "AppRole", owner: "Platform", score: 41, grade: "E", lost: [["Can give itself more rights", "critical", 30], ["Can read every secret", "high", 16], ["Shared by several applications", "medium", 9], ["Works from any network", "low", 4]], near: [["secret/orders", "vault_mount"], ["secret/payments", "vault_mount"]] },
  { key: "kong", platform: "Kong Gateway", name: "price-comparison", type: "kong_consumer", kind: "Consumer", score: 87, grade: "B", lost: [["Has no owner", "medium", 9], ["Works from any network", "low", 4]], near: [["price comparison key", "kong_key_auth"]] },
  { key: "kafka", platform: "Apache Kafka", name: "connect", type: "kafka_principal", kind: "Principal", owner: "Data", score: 71, grade: "C", lost: [["Can do everything in a service", "high", 16], ["Shared by several applications", "medium", 9], ["Works from any network", "low", 4]], near: [["orders.events", "kafka_topic"], ["payments.events", "kafka_topic"]] },
  { key: "rabbitmq", platform: "RabbitMQ", name: "guest", type: "rmq_user", kind: "User", score: 41, grade: "E", lost: [["Holds administrator rights", "critical", 30], ["Default guest user is active", "high", 16], ["Has no owner", "medium", 9], ["Works from any network", "low", 4]], near: [["guest password", "rmq_password"]] },
  { key: "postgres", platform: "PostgreSQL", name: "etl_loader", type: "pg_role", kind: "Login role", owner: "Data", score: 80, grade: "B", lost: [["Can do everything in a service", "high", 16], ["Works from any network", "low", 4]], near: [["public.orders", "pg_schema"], ["public.payments", "pg_schema"]] },
  { key: "ping", platform: "PingOne", name: "customer-export", type: "ping_worker_app", kind: "Worker app", owner: "Marketing", score: 70, grade: "C", lost: [["Holds administrator rights", "critical", 30]], near: [["Environment Admin", "ping_admin_role"], ["customer-export secret", "ping_client_secret"]] },
];
export const WATCHED = SHOWN.map((s) => s.key);

/** What the product does, shown with a piece of it: pick a platform, see one identity there and why it scores as it does. */
export function Showcase() {
  const [at, setAt] = useState(0), s = SHOWN[at];
  return (
    <aside aria-label="A look inside" className="flex flex-col justify-center rounded-2xl border bg-side px-10 py-12 max-xl:hidden 2xl:px-14">
      <div className="mx-auto w-full max-w-[37rem]">
        <p className="max-w-[24ch] text-[2.25rem] font-medium leading-[2.75rem] tracking-[-0.022em] text-balance">Every machine identity, on every platform, in one place.</p>
        <div role="group" aria-label="Platforms" className="mt-9 grid grid-cols-12 gap-2">
          {SHOWN.map((p, i) => (
            <Tip key={p.key} text={p.platform}>
              <button type="button" aria-label={p.platform} aria-pressed={i === at} onClick={() => setAt(i)} onMouseEnter={() => setAt(i)} className={cn("item grid aspect-square place-items-center rounded-md outline-offset-2 transition-shadow", i === at && "shadow-[0_0_0_2px_var(--side),0_0_0_4px_var(--brand)]")}><Emblem name={p.key} className="size-full" /></button>
            </Tip>
          ))}
        </div>
        <section aria-live="polite" className="panel mt-6 overflow-hidden rounded-xl border bg-surface shadow-btn">
          <header key={`h-${s.key}`} className="fade-in flex items-center gap-3.5 px-6 pb-5 pt-5">
            <Emblem name={s.key} type={s.type} className="size-11" />
            <div className="min-w-0 flex-1"><p className="truncate text-lg font-medium">{s.name}</p><p className="truncate text-ink-2">{s.kind}, {s.platform}</p></div>
            <div className="shrink-0"><p className="text-sm text-ink-2">Owner</p><div className="mt-0.5"><Owner team={s.owner} /></div></div>
          </header>
          <div className="grid grid-cols-[15rem_minmax(0,1fr)] border-t">
            <div className="flex items-center border-r px-6 py-6"><Gauge key={s.key} score={s.score} grade={s.grade} className="max-w-[13rem]" /></div>
            <div className="px-6 py-5">
              <p className="font-medium">Why not 100</p>
              <ul key={`l-${s.key}`} className="fade-in mt-2 min-h-[9.25rem]">
                {s.lost.map(([what, how, points]) => <li key={what} className="flex h-9 items-center gap-2.5"><Severity value={how} bare /><span className="min-w-0 flex-1 truncate">{what}</span><span className="num text-ink-2">−{points}</span></li>)}
              </ul>
            </div>
          </div>
          <footer key={`f-${s.key}`} className="fade-in flex h-14 items-center gap-2 overflow-hidden border-t bg-soft px-6">
            <span className="mr-1 shrink-0 text-ink-2">Tied to</span>
            {s.near.length ? s.near.map(([name, type]) => <span key={name} className="pick inline-flex h-8 min-w-0 items-center gap-2 rounded-md border bg-surface pl-1.5 pr-2.5"><Emblem name={s.key} type={type} className="size-5 rounded-[5px]" /><span className="truncate">{name}</span></span>) : <span>nothing it still uses</span>}
          </footer>
        </section>
        <p className="mt-4 text-sm text-ink-2">Aster is a made-up company. You can open it yourself in an empty workspace.</p>
      </div>
    </aside>
  );
}
