"use client";
import { AppWindowIcon, CertificateIcon, CpuIcon, DesktopTowerIcon, FlowArrowIcon, FoldersIcon, GlobeSimpleIcon, KeyIcon, MaskHappyIcon, RobotIcon, ShieldCheckIcon, SirenIcon, UserIcon, UsersThreeIcon, type Icon } from "@phosphor-icons/react";
import { cn } from "@/lib/cn";
import { useNames } from "@/lib/hooks";
import { MARKS } from "./brand-marks";
import { ACTIONS, SERVICES } from "./service-marks";
import { hueOf, Tip } from "./ui";
import { VENDORS } from "./vendor-marks";

const SAME: Record<string, string> = { azure_devops: "azure", codecommit: "aws", active_directory: "microsoft", windows: "microsoft", defender: "microsoft", m365: "microsoft" };
/** The platform's own mark, in its own colours. */
export function PlatformMark({ name, className }: { name: string; className?: string }) {
  if (name === "ping") return <img src="/brand/ping.webp" alt="" width={120} height={120} draggable={false} className={cn("size-4 shrink-0 rounded-[18%]", className)} />; // eslint-disable-line @next/next/no-img-element -- PingOne publishes its mark only as a picture
  const m = MARKS[SAME[name] ?? name];
  return m ? <svg viewBox={m[0]} className={cn("size-4 shrink-0", className)} aria-hidden dangerouslySetInnerHTML={{ __html: m[1] }} /> : <span aria-hidden className={cn("grid size-4 shrink-0 place-items-center text-xs font-semibold uppercase", className)}>{name[0]}</span>;
}
/** Services of AWS that have an icon of their own, by the type of the object. */
const SERVICE: [RegExp, string][] = [[/^aws_lambda/, "lambda"], [/^aws_ec2/, "ec2"], [/^aws_ecs/, "ecs"], [/^aws_eks/, "eks"], [/^aws_codebuild/, "codebuild"], [/^aws_s3/, "s3"], [/^aws_rds/, "rds"], [/^aws_dynamodb/, "dynamodb"], [/^aws_secretsmanager/, "secrets"], [/^aws_ssm/, "ssm"], [/^aws_acm/, "acm"], [/^aws_kms/, "kms"], [/^aws_sqs/, "sqs"], [/^aws_sns/, "sns"], [/^aws_(iam|access_key|managed|inline|oidc|sts|permission|root)/, "iam"]];
/** What kind of thing it is: a small sign on its own colour, the same on every platform. */
const KINDS: [RegExp, string, Icon][] = [
  [/^incident$/, "#cf3a16", SirenIcon], [/^computer$/, "#5f6368", DesktopTowerIcon], [/^address$/, "#5f6368", GlobeSimpleIcon],
  [/^(entra_|okta_|ping_|google_|ad_|guest_)?(user|person|human)$/, "#3f6f8f", UserIcon],
  [/access_key|_token|secret|_pat|_jwt|password|scram|key_auth|basic_auth|deploy_key|app_key|_jwk|credential$|hmac|oauth2$/, "#9a5b00", KeyIcon],
  [/cert/, "#2a8453", CertificateIcon],
  [/directory_role|admin_role|custom_role|clusterrole|rbac|k8s_role$|jenkins_role|kafka_role|github_role|vault_policy|managed_policy|inline_policy|rmq_tag|app_role|permission|acl/, "#5f6368", ShieldCheckIcon],
  [/iam_role|approle|managed_identity|oidc|github_oidc/, "#6a3fd6", MaskHappyIcon],
  [/pipeline|workflow|codebuild/, "#c2286b", FlowArrowIcon],
  [/group|population/, "#4a5fc9", UsersThreeIcon],
  [/workload|lambda|ec2|ecs|task|function/, "#c2410c", CpuIcon],
  [/service_principal|registration|service_app|worker_app|oauth_client|api_service|github_app$|kong_service|consumer/, "#0f7d74", AppWindowIcon],
  [/user|service_account|principal|entity|pg_role/, "#2f6fe0", RobotIcon],
  [/bucket|table|instance|database|schema|topic|vhost|mount|namespace|repository|vault|storage|route|folder|population/, "#0f7fb5", FoldersIcon],
];
const kindOf = (type: string) => KINDS.find(([re]) => re.test(type));
/** Only the sign, for lists where the platform is already said. */
export function KindMark({ type, className }: { type: string; className?: string }) {
  const [, ground, Sign] = kindOf(type) ?? [null, "#5f6368", FoldersIcon] as const;
  return <span aria-hidden className={cn("grid size-7 shrink-0 place-items-center rounded-[7px] text-white", className)} style={{ background: ground }}><Sign weight="fill" className="size-[56%]" /></span>;
}
/** The tile alone, without the words of the server: for pages before the sign-in. */
export function Emblem({ name, type, className, said = { "aria-hidden": true } }: { name: string; type?: string | null; className?: string; said?: React.HTMLAttributes<HTMLSpanElement> }) {
  const key = type && SERVICE.find(([re]) => re.test(type))?.[1], own = key ? SERVICES[key] : null, flow = type === "github_workflow";
  const kind = type && (!own || key === "iam") ? kindOf(type) : null;
  const Sign = kind?.[2];
  return (
    <span {...said} className={cn("face relative grid size-9 shrink-0 place-items-center rounded-md", own ? "text-white" : "border plate shadow-btn", className)} style={own ? { background: own[0] } : undefined}>
      {own ? <svg viewBox="0 0 256 256" aria-hidden className="size-full" dangerouslySetInnerHTML={{ __html: own[1] }} /> : flow ? <svg viewBox={ACTIONS[0]} aria-hidden className="size-[58%]" dangerouslySetInnerHTML={{ __html: ACTIONS[1] }} /> : <PlatformMark name={name} className="size-[58%]" />}
      {Sign && <span className="absolute -bottom-[3px] -right-[3px] grid size-[44%] place-items-center rounded-[5px] text-white ring-2 ring-surface" style={{ background: kind[1] }}><Sign weight="fill" className="size-[72%]" /></span>}
    </span>
  );
}
/** A platform on its tile, or with a type the service itself. Marks keep their own colours, so the tile stays white in the dark too. */
export function PlatformTile({ name, type, className, tip }: { name: string; type?: string | null; className?: string; tip?: boolean }) {
  const n = useNames(), label = [type && n.type(type), n.platform(name)].filter(Boolean).join(", ");
  return tip ? <Tip text={label}><Emblem name={name} type={type} className={className} said={{ role: "img", "aria-label": label }} /></Tip> : <Emblem name={name} type={type} className={className} />;
}
/** Another company: its own mark when we have it, otherwise its first letter, with the platform it comes from in the corner. */
export function VendorTile({ name, platform }: { name: string; platform: string }) {
  const m = VENDORS[Object.keys(VENDORS).find((k) => name.toLowerCase().startsWith(k)) ?? ""];
  return <span aria-hidden className="relative shrink-0">{m ? <span className="grid size-9 plate place-items-center rounded-md border shadow-btn"><svg viewBox={m[0]} className="size-[58%]" dangerouslySetInnerHTML={{ __html: m[1] }} /></span> : <span className="tag grid size-9 place-items-center rounded-md font-semibold" style={{ "--h": hueOf(name) } as React.CSSProperties}>{name.trim()[0]?.toUpperCase()}</span>}<PlatformTile name={platform} className="absolute -bottom-1 -right-1.5 size-[18px] rounded-[5px] shadow-none" /></span>;
}
/** Several platforms in one small row, the first ones laid over each other. */
export function PlatformStack({ names, max = 4 }: { names: string[]; max?: number }) {
  return <span aria-hidden className="flex items-center">{names.slice(0, max).map((n, i) => <span key={n} className={cn("grid size-6 place-items-center rounded-full border plate ring-2 ring-surface", i && "-ml-1.5")}><PlatformMark name={n} className="size-3.5" /></span>)}{names.length > max && <span className="num ml-1 text-sm text-ink-2">+{names.length - max}</span>}</span>;
}
