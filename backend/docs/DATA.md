# Where the data of each page comes from, and what is still missing

Compared with the schema of 29 December 2026 (55 tables of a company and three in the registry `on_prem_tenant_records`). What is still missing, and what works without it: [DATABASE.md](../../DATABASE.md#which-tables-are-still-missing-and-what-works-without-them). `nhi check -workspace acme` compares the same things with a running database: how many rows there are, how old they are and who should fill them.

## Which table feeds which page

| Page | Reads | Filled by |
|---|---|---|
| Inventory, access graph | `principal`, `credential`, `entitlement`, `binding`, `resource`, `principal_version` | discovery |
| Integrations | `platform_connection`, `sync_run` | discovery; a connection added in the console by this service |
| Genome, unusual behaviour, sign-ins and changes | `events`, `baselines`, `baseline_values`, `baseline_decisions`, `rules`, `alerts`, `monitor_state` | NHI monitor, only read here |
| Alerts | `alerts`, `alert_events` of the monitor, and our own `alert` | NHI monitor and this service |
| Posture, findings, guardrails | `ispm_*` of your scanner where it has scored a connection; everything else is scored here | your scanner, this service |
| Fixes, approvals, reports, settings, audit log | tables of our own, see below | people, in the dashboard |
| Credential exposure | `secscan_findings`, `secscan_deep_findings`, `secscan_ledger_*`, `secscan_deepscan_*`, `secscan_allowlist_*` | your secret scanner; decisions are written back into its columns. Without these tables the page reads `secret_finding` |
| Incident management | `itdr_*`, `itdr_findings` | your threat detection, see below |
| Threat investigation | `awsca_*`, only read here | your assessment service; uploads and decisions go through it (`NHI_ASSESSMENT_SERVICE_URL`) |

## Threat detection (ITDR)

The tables are found by their names in the schema of the company, beside all the others. If the threat detection knows the company by another number than `tenant.tenant_id`, put that number as `itdr_tenant_id` into the settings of the company in the registry (`tenant.settings`). `nhi check` says which table, column or company number does not fit.

| On the page | Table | Must be there |
|---|---|---|
| Title, priority, status, first and last time | `itdr_correlated_incidents` | `incident_id`, `title`, `priority`, `status`, `first_seen`, `last_seen`, `critical_activity_count` |
| Text under the title | the same, column `description` (or `summary`, `narrative`) | no. **Without it two sentences are made from the first and the last step that was seen** |
| Attack story, triggered events | `itdr_alerts` | `incident_id`, `rule_name`, `mitre_id`, `severity`, `actor_name`, `entities`, `first_seen`, `occurrence_count` |
| Text and command of one event | the same, `description` and `command_line` | no, the line is left out |
| Mitigations | `itdr_incident_mitigations` | `incident_id`, name, target, `status` |
| Lateral movement | `itdr_movement_hops` | `incident_id`, source, target, time |
| History | `itdr_incident_activity` | `incident_id`, text, time |
| May belong together | `itdr_incident_relations` | both incidents |
| Rules triggered | `itdr_findings` | without the table it is worked out from the alerts |

Every value is looked for under the names it has in your schema and under those of the older `itdr_test_…` tables; what is not there stays empty. `itdr_findings` and `itdr_movement_hops` are not in the schema yet. What an attack is, what it gives, what stops it and what may come next is not in your database: it is our own catalogue, see [ATTACKS.md](ATTACKS.md).

Written into these tables are only: resolved (status, who, when) and the columns of `itdr_findings` that are meant for people.

## 1. Missing in your database, and only discovery can deliver it

The tables are made by our migration, so nothing breaks. They stay empty until discovery writes them, and the page says that there is nothing yet.

| Table | Without it |
|---|---|
| `access_role`, `role_assignment` | Roles is empty; nobody can see who holds which role; the posture of an Entra application misses its directory roles |
| `directory_group`, `group_member` | Groups is empty; rights that come through a group are not seen |
| `object_change` | Changes is empty (`principal_version` holds the history of principals only, without what changed) |
| `code_repository` | "nothing found" cannot be told from "never searched" |

| Column | Without it |
|---|---|
| `principal.owner_team`, `owner_contact` filled in | every identity counts as without an owner. Can also be set by hand in the dashboard |
| `principal.environment`, `region` | no filter by production or region |
| `credential.display_name`, `last_seen`, `deleted_at` | a key that was removed on the platform keeps looking alive |
| `entitlement.last_used_at`, `binding.last_used_at`, `binding.sessions` | unused rights cannot be found |
| `resource.is_public`, `owner_team`, `deleted_at` | public data cannot be found |
| `sync_run.finished_at` and `status = 'complete'` | **nothing of the connection is scored**. Only a read that finished is trusted, or everything not read yet would count as gone |

## 2. Missing facts, not tables

- **All identities, not only the active ones.** The monitor writes a principal when it sees it act. The ones that never do anything are the ones posture is about, and they come only from a full read of the directory.
- **Events for the other platforms.** The monitor covers Entra. For AWS, Okta and the rest there is no activity, so no genome, no unusual behaviour and no "unused for 90 days".
- **History.** Trends start on the day of the first scan. Nothing is made up for the days before.
- **Decisions about unusual behaviour** are saved here (`alert_decision`). The monitor does not read them; it has a table `baseline_decisions` for that, but its tables are read only for us. As long as that is so, saying "expected" here hides it here and teaches the monitor nothing.
- **One-click fixes** need an account on the platform that may write. Your secret store gives it to this service, see [SECURITY.md](SECURITY.md). Until then every finding has its steps for a person.

## 3. Made by us, not in your database before

The dashboard fills these itself; you do not have to deliver anything. Every single table with its purpose is in [DATABASE.md](../../DATABASE.md#all-new-tables-and-what-each-one-is-for).

| Tables | For |
|---|---|
| `console_remediation_plans`, `_approvals`, `_events`, `_guides`, `_runs` | fixes, their approvals and their proof. `remediation_…` without `console_` belongs to your remediator |
| `alert`, `alert_decision` | alerts of posture, and who took care of an alert |
| `activity_event`, `activity_daily`, `behaviour_baseline`, `behaviour_anomaly`, `monitor_seen`, `monitor_habit` | activity of platforms without the monitor, and sums that keep the pages fast |
| `incident_owner`, `incident_note`, `incident_by_hand`, `incident_guide`, `incident_false_positive` | what people do about an incident: assigned to, notes, mitigations done by hand or not required, ticked steps, no attack |
| `report`, `user_settings`, `owner_assignment` | reports, choices of a person, owners set by hand |
| `console_ispm_*`, `scanner_seen` | our side of posture, beside your `ispm_*` tables |
| Registry: `user_session`, `refresh_token`, `sso_state`, `audit_log`, `schema_migration` | sign-in and the audit log. Your `refresh_tokens` stays as it is and is not used |

Columns that were added to your tables (`platform_connection`, `credential`, `entitlement`, `binding`, `resource`, `secret_finding`, `sync_run`, `principal`, `dashboard_user`) are all optional or have a default, so the programs that write there today go on working.

## 4. Yours, and not used yet

`ispm_auto_policies`, `ispm_jira_sync`, `ispm_jira_tickets`, `ispm_email_sync`, `ispm_okta_evidence`, `ispm_okta_scan_scope`, `refresh_tokens`, and the `remediation_*` tables of your remediator, which nothing writes yet. There is no page for them.

## Before the first start

- `tenant.tenant_id` in the registry has to be the `tenant_id` in the data. `nhi tenant add` takes it from the data; with several of them in there, name it with `-tenant`.
- The platform key is the short one: `entra`, `aws`, `okta`. `nhi check` names the ones that nobody knows.
- The database user of this service has to own the tables or be allowed to alter them, for the migration only.
