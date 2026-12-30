# New tables, migration and setup, in short

## How the backend reads your tables

The token says which company it is. `db_name` in `on_prem_tenant_records.tenant` is the schema that is read. The browser cannot choose another one. Tables are looked for once a minute, so new ones appear without a restart. Nothing is copied.

| Page | Tables | Matched to the company by | Written back |
|---|---|---|---|
| Credential exposure | `secscan_findings`, `secscan_deep_findings`, `secscan_ledger_*`, `secscan_allowlist_*` | `client_id` = the connected account in `platform_connection` | `analyst_*` columns, `secscan_allowlist_dashboard` |
| Incident management | `itdr_*`, `itdr_findings` | `tenant_id`, where the table has it | resolved (status, who, when), analyst fields of `itdr_findings` |
| Genome | `events`, `baselines`, `baseline_values`, `rules`, `alerts` | `connection_id` through `platform_connection` | nothing |
| Threat investigation | the nine `awsca_*` tables | the schema of the company, and `case_id` | nothing directly. Uploads, the analysis and decisions go through your assessment service, which writes them |

- All of these tables, also those of the ITDR and of the assessment service, are in the one schema of the company. There is no setting for another database or another schema.
- A row of the ITDR is shown when its `tenant_id` is the `tenant_id` of the company in `on_prem_tenant_records.tenant`.
- `nhi check -workspace <slug>` shows what was found and what does not fit.

## Which tables are still missing, and what works without them

Tested on an empty database made of exactly the schema of 29 December 2026: 3 tables in `on_prem_tenant_records` (`tenant`, `dashboard_user`, `refresh_tokens`) and 55 in the schema of the company.

**Can people sign in?** Not with those tables alone. The sign-in needs `user_session`, `refresh_token` and `audit_log` beside `tenant`. `nhi migrate` makes them, together with all the other tables of ours. After that one step sign-in works and every page opens without an error, also while the tables below are missing.

**Made by `nhi migrate`, nobody has to write them**

| Feature | Tables | Without them |
|---|---|---|
| Sign-in, sessions, audit log | `user_session`, `refresh_token`, `audit_log`, `sso_state`, `schema_migration`, and 6 columns in `dashboard_user` | nobody can sign in |
| Everything else of ours | the 48 tables under [All new tables](#all-new-tables-and-what-each-one-is-for) | the company is not opened at all: it is all or nothing |

**From the other services. Only the page named here is affected**

| Feature | Missing | Until it is there |
|---|---|---|
| Threat investigation | all nine `awsca_*` | the page says that there are no cases yet |
| Credential exposure | all `secscan_*` | the page shows `secret_finding`, without repositories, branches and the scans of the history |
| Triggered rules | `itdr_findings` | the list is worked out from `itdr_alerts`. Closing, accepting and assigning are not possible |
| Blast Radius, lateral movement | `itdr_movement_hops` | the moves from machine to machine are left out |
| Incident page, three details | columns `itdr_correlated_incidents.sla_due_at`, `itdr_incident_activity.status`, `itdr_alerts.log_source` | "SLA breached", the column Status and the source are left out |
| Inventory: Roles, Groups, Changes | nothing, the tables are ours | they stay empty until discovery writes them |

**There, and complete:** Inventory, Access graph, Genome, Alerts, Posture, Remediation, Incident management, Integrations, Reports, Settings.

Two things about the new `remediation_*` tables (`remediation_plans`, `remediation_approvals` and so on): they belong to your remediator and are not touched. Ours had the same names and are now called `console_remediation_*`. Where an earlier version made them, `nhi migrate` renames them with everything in them. The plans of your remediator are not shown yet, because nothing writes these tables so far. The guide also names `remediation_guides`, which is not in the schema.

## All new tables, and what each one is for

### Ours: `nhi migrate` makes them

53 tables, measured on the schema of 29 December 2026: 48 in the schema of the company, 5 beside `tenant`. No other service has to write to them. The backend shows a company only once they are there.

**Incident page (5)**

| Table | What it is for |
|---|---|
| `incident_owner` | who an incident is assigned to, by whom, when |
| `incident_note` | findings and notes that people write |
| `incident_by_hand` | a mitigation that a person carried out, or that an administrator marked Not required, with the reason |
| `incident_guide` | which of the seven steps of the guided investigation are ticked, by whom, when |
| `incident_false_positive` | incidents that were no attack: reason, by whom, when |

**Sign-in and audit (5, beside `tenant`)**

| Table | What it is for |
|---|---|
| `user_session` | who is signed in, from where, until when |
| `refresh_token` | keeps a session alive; only a hash of the token |
| `sso_state` | one sign-in through SSO while it is under way |
| `audit_log` | who did what, and when |
| `schema_migration` | which migration files were run |

**Fixes under Remediation (5)**

`remediation_…` without `console_` belongs to your remediator.

| Table | What it is for |
|---|---|
| `console_remediation_guides` | the text of a guided fix for each guardrail |
| `console_remediation_plans` | one fix: what, for which findings, how far it is |
| `console_remediation_approvals` | who approved or refused it |
| `console_remediation_events` | its history |
| `console_remediation_runs` | every one-click run, and every undo |

**Alerts, activity and Genome (9)**

| Table | What it is for |
|---|---|
| `alert` | the alerts of the dashboard itself |
| `alert_decision` | what people decided about an alert of the genome monitor. The monitor's own row stays as it is |
| `activity_event`, `activity_event_default` | the log of what identities did, for platforms the monitor does not cover. One part per month |
| `activity_daily` | the same added up per day, so that the pages open fast |
| `behaviour_baseline` | what is normal for an identity, for those platforms |
| `behaviour_anomaly` | what was not normal |
| `monitor_habit` | active hours and networks of an identity, worked out from the monitor's tables |
| `monitor_seen` | how far the monitor's events were added up |

**Discovery (6)**

| Table | What it is for |
|---|---|
| `access_role` | roles |
| `role_assignment` | who has which role |
| `directory_group` | groups |
| `group_member` | who is in which group |
| `object_change` | what each sync found new, changed or gone: the Changes page |
| `code_repository` | which code was scanned, so that "nothing found" is not mixed up with "never scanned" |

Roles, groups and Changes stay empty until a collector writes them.

**Posture (18)**

Your scanner already has tables called `ispm_…`. Ours are called `console_ispm_…`, so yours stay as they are.

| Table | What it is for |
|---|---|
| `console_ispm_rule_weights` | the guardrails: weight, severity, on or off |
| `console_ispm_pillars`, `console_ispm_categories`, `console_ispm_subject_types` | how they are grouped, and for which kind of identity |
| `console_ispm_nhi_findings`, `console_ispm_finding_history` | the findings, and every change of their status |
| `console_ispm_subject_checks` | passed or failed, for each identity and guardrail |
| `console_ispm_rule_evaluations` | how many were looked at and failed, for each guardrail |
| `console_ispm_subject_posture` | the score of each identity now |
| `console_ispm_subject_posture_hourly`, `console_ispm_subject_posture_daily`, `console_ispm_subject_posture_daily_default` | the score over time |
| `console_ispm_posture_snapshots`, `console_ispm_nhi_dashboard_cache` | the totals on Home and Posture, over time |
| `console_ispm_scan_history` | every scan |
| `console_ispm_subject_links` | what an identity can reach: Access graph and Blast Radius |
| `console_ispm_scope_registry` | outside accounts that are trusted |
| `console_ispm_connection_settings` | settings of a connection: one-click fixes, approvals needed |

**The rest (5)**

| Table | What it is for |
|---|---|
| `leak_decision` | what was done about an exposed secret, and why |
| `scanner_seen` | which scan of your posture scanner was taken over last |
| `owner_assignment` | an owner that a person set. The next sync does not overwrite it |
| `user_settings` | chosen platforms and other choices of a person |
| `report` | reports that were made |

### Wanted from the ITDR team

They go into the same schema, beside the other `itdr_…` tables. We do not make them, because the threat detection fills them. The names are proposals. The page works without them; the part in the last column is simply not shown.

| Table or column | What it has to hold | What it is for |
|---|---|---|
| `itdr_correlated_incidents.sla_due_at` (time) | by when an answer is due | "SLA breached" in the timeline |
| `itdr_incident_activity.status` | `COMPLETED`, `IN_PROGRESS` or `FAILED` | the column Status in Alerts Raised |
| `itdr_alerts.log_source` | Authentication, Honeypot and so on | the source in the timeline |
| new table `itdr_mitigation_evidence` | `mitigation_id`, `event_id`, `seen_at`, `text` | "Observed in logs" at a mitigation |
| new table `itdr_blast_objects` | `incident_id`, `object_name`, `object_type`, `state` (suspected or verified unaffected), `reason`, `checked_at` | "Suspected" and "Verified unaffected" in Blast Radius |
| `itdr_correlated_incidents`: `playbook`, `ticket_id` | the playbook that ran, the number of the ticket | the line under Mitigation |

The first three are read as soon as the column is there. The other three also need a small change in the dashboard.

## Incident page: which table fills which tab

`…` stands for `itdr_`; the older names with `itdr_test_` are still read as well. These tables belong to the threat detection (ITDR). One incident is one row in `…correlated_incidents`; everything else is found by its `incident_id`.

| Mark | Meaning |
|---|---|
| **Known** | the table and the column are in the schema of 29 December 2026 |
| **Confirm** | the table is there, but what is inside the column is not described |
| **Ours** | saved in a table of our dashboard, nothing is needed from you |
| **Missing** | none of the documents we have names a table for it |

| Tab | Main table | Also read |
|---|---|---|
| Top of the page | `…correlated_incidents` | |
| Investigation | `…alerts` | `…incident_activity`, and ours: `incident_owner`, `incident_guide`, `incident_note` |
| Mitigation | `…incident_mitigations` | ours: `incident_by_hand` |
| MITRE Attack Map | `…alerts` | nothing; the map is worked out, not stored |
| Blast Radius | `…alerts`, `…movement_hops` | `…incident_mitigations`, `principal`, `ispm_subject_links` |
| Triggered Events | `…alerts` | |
| Alerts Raised | `…incident_activity` | |

### Top of the page

| On screen | Table and column | |
|---|---|---|
| Title, incident ID | `…correlated_incidents`: `title`, `incident_id` | Known |
| Open, Critical | the same: `status`, `priority` (P1 to P4) | Known |
| Critical activity | the same: `critical_activity_count` | Known |
| Detected | the same: `first_seen` | Known |
| Resolved, by whom | the same: `resolved_at`, `resolved_by` | Known |
| False Positive | `incident_false_positive`. The row of the ITDR stays as it is | Ours |

### 1. Investigation

| On screen | Table and column | |
|---|---|---|
| Affected identity | `…alerts`: `actor_name`, `actor_email` | Known |
| Its platform (AD) | `…alerts` has no platform. It is worked out from `category_id`, `use_case_id` and the rule; what names no platform counts as Active Directory | Missing |
| Rule number | `…alerts`: `rule_id` | Known |
| Timeline: technique, severity | `…alerts`: `mitre_id`, `technique_name`, `severity` | Known |
| Timeline: time, title | `…alerts`: `first_seen`, `rule_name` | Known |
| Timeline: text | `…alerts` has no description. Where a stolen key was used, `key_stolen_by`, `key_stolen_at` and `key_theft_ip` make the sentence | Missing |
| Timeline: source (Authentication, Honeypot) | `…alerts`: `log_source` | Missing |
| Timeline: machine | `…alerts`: `entities` (JSON) | Known, its keys to confirm |
| SLA breached | `…correlated_incidents`: `sla_due_at`. Shown when it has passed; without the column nothing is shown | Missing |
| Owner | `incident_owner`. The ITDR has `incident_assigns`, which we do not write | Ours |
| Guided investigation, the steps | fixed text, no table needed | |
| Guided investigation, what is ticked, by whom, when | `incident_guide` | Ours |
| Findings and notes | `incident_note` | Ours |

### 2. Mitigation

| On screen | Table and column | |
|---|---|---|
| Pending or done | `…incident_mitigations`: `status` (`EXECUTED` is done) | Known |
| Automated or manual | the same: `mode` | Known, its values to confirm |
| Name, text, target | the same: `label`, `detail`, `targets` (JSON) | Known, the keys of `targets` to confirm |
| Time, by whom, result | the same: `executed_at`, `executed_by`, `result`, `error` | Known |
| Cannot be resolved yet | counted: every row of the incident that is not `EXECUTED` | Known |
| Confirm & Execute | carried out by the ITDR backend, which writes the result and a row in `…incident_activity`. Our dashboard has no such button: it marks an action as done by hand, in `incident_by_hand` | Ours |
| Not required, by an admin | `incident_by_hand`: `not_required`, with the reason | Ours |
| Observed in logs (event 4724 and so on) | the link from a mitigation to the log event that proves it | Missing |
| Playbook, ticket number | | Missing |

### 3. MITRE Attack Map

| On screen | Table and column | |
|---|---|---|
| Confirmed steps | `…alerts`: `mitre_id`, `technique_name`, in the order of `first_seen` | Known |
| Current | the last of them | Known |
| Possible next | not in the database. Our dashboard has its own list of attacks, see [ATTACKS.md](backend/docs/ATTACKS.md) | |

### 4. Blast Radius

The ITDR document says that this tab reads no incident table: a separate service asks Active Directory live. We cannot reach that service, so our dashboard works it out from the tables.

| On screen | Table and column | |
|---|---|---|
| Compromised | `…alerts`: `actor_name`, and the source machine in `entities` | Known |
| Confirmed impact | `…alerts`: the target in `entities` | Known |
| Spread from there | `…movement_hops`: source, target, account, time | Missing |
| Reachable, not yet observed | `principal` for the account, `ispm_subject_links` for what it can reach. Only for accounts that discovery has read | Known |
| Contained | worked out: a mitigation with `EXECUTED` whose target is this account or machine | Known |
| Evidence window | worked out from the first and the last event. The picture shows 24 hours before and 6 hours after | Missing: the rule for it |
| Suspected | what makes something suspected | Missing |
| Verified unaffected | who or what verified it | Missing |
| Telemetry events in window | the older `itdr_events` may hold them, but the ITDR document asks us not to build on it | Missing |

### 5. Triggered Events

| On screen | Table and column | |
|---|---|---|
| Time | `…alerts`: `first_seen` | Known |
| Event text | `…alerts`: `rule_name`, and `command_line` where there is one | Known |
| How many times | `…alerts`: `occurrence_count` | Known |
| Addresses, machine | `…alerts`: `entities` | Known, its keys to confirm |
| Event ID (1644, 4769, 4624) | a column of its own, or only inside the text? | Confirm |

### 6. Alerts Raised

| On screen | Table and column | |
|---|---|---|
| Notification | `…incident_activity`: `title`, `kind`, `actor` | Known |
| Timeline | the same: `at` | Known |
| Completed, In Progress | the same: `status`. Without it the column is not shown | Missing |

The bell uses another table, `incident_notifications`. It is not what this tab shows.

### What we need from the ITDR team

1. The `CREATE TABLE` of `itdr_findings` and `itdr_movement_hops`, or word that they are not coming.
2. One example each of `entities` and `targets` (JSON), and the values `mode` can have.
3. Whether the tables and columns under [Wanted from the ITDR team](#wanted-from-the-itdr-team) exist already under another name, or can be added.

## Threat investigation: which table fills which tab

These nine tables belong to your assessment service. It makes them in the schema of the company with the first case; `nhi migrate` does not make them. Until they are there, the page says so and everything else works. Each case is kept apart by row security: the backend sets `awsca.case_id` before it reads, and filters on `case_id` as well.

| Table | What it holds |
|---|---|
| `awsca_cases` | one case: name, when, and in `settings` the result of the analysis, the names of the accounts and the expected administrators |
| `awsca_files` | the uploaded files: size, status, how many events were new, time range |
| `awsca_digests` | the digest files of AWS that prove a log is complete |
| `awsca_events` | every event that was read from the files |
| `awsca_findings` | what the analysis found, with the ids of the events behind it |
| `awsca_stories` | the incidents: findings that belong together, in steps |
| `awsca_identities` | everybody who acts in the logs, with counts and the worst finding |
| `awsca_review` | what a person decided about a finding |
| `awsca_allowlist` | what is expected from now on |

| Tab | Tables |
|---|---|
| Choice of the case, verdict | `awsca_cases`, `awsca_files` |
| Overview | `awsca_cases` (`settings.analysis`), `awsca_stories`, `awsca_findings`, `awsca_identities`, `awsca_events` |
| Incidents | `awsca_stories`, `awsca_findings` |
| Findings | `awsca_findings`, `awsca_review`, `awsca_events` for the evidence |
| Identities | `awsca_identities` |
| Events | `awsca_events`, `awsca_files` |
| Files | `awsca_files` |
| Add logs, Read & analyse | the assessment service, see below |

Reading needs only the tables. A new case, uploading, Read & analyse, decisions and the report are the work of the assessment service, as in your backend before. Give its address in `NHI_ASSESSMENT_SERVICE_URL`; without it the page only shows what is there. The service has no sign-in of its own, so it belongs in the private network, never on the internet.

An earlier version of this dashboard made the tables `investigation`, `investigation_subject` and `investigation_note`. They are no longer made and no longer used. Where they exist, they are left alone.

## Why a migration, and what it does

The dashboard saves things of its own: sessions, audit log, fixes, approvals, reports, incident notes. Measured on the schema of 29 December 2026:

- 53 new tables, listed under [All new tables](#all-new-tables-and-what-each-one-is-for)
- 64 optional columns in 9 tables: `platform_connection`, `principal`, `credential`, `entitlement`, `binding`, `resource`, `secret_finding`, `sync_run`, `dashboard_user`
- `principal_id` may be empty afterwards in `credential` and `entitlement`
- no row and no column is removed
- the tables of the secret scanner, ITDR, the genome monitor, the assessment service and `ispm_*` are not altered

It runs only when it is called, never at a start. Afterwards one connection cannot have two living rows with the same `native_id`. If there are such rows already, it stops and leaves the schema of the company as it was.

The tables can also be made by hand: `nhi migrate -workspace <slug> -print` writes one SQL file, in one transaction. After it was run, the service knows that it was, and nothing has to be repeated.

## Setup

Backend, `backend/.env` (copy `.env.example`):

```env
NHI_DB_HOST=
NHI_DB_NAME=nhi_db
NHI_DB_USER=
NHI_DB_PASSWORD=
NHI_JWT_SECRET=            # random text, 32 characters or more
NHI_PUBLIC_URL=http://localhost:3000
```

Frontend: only `API_URL`, the address of the backend. The example needs nothing.

In the folder `backend`:

```sh
docker compose run --rm migrate -workspace <slug> -print     # only shows the SQL
docker compose run --rm migrate -workspace <slug>            # once per company, and after an update with new tables
FRONTEND_DIR=../frontend docker compose --profile web up -d --build
```

Take a backup first. The database user has to own the discovery tables for the migration.

## Still open

- ITDR: the three points under [What we need from the ITDR team](#what-we-need-from-the-itdr-team).
- Posture: `connection_id` in `ispm_*` and `remediation_*` is the account number of the platform (`platform_connection.external_account_id`). `tenant_id` there has to be the `tenant_id` of the company in `on_prem_tenant_records.tenant`.
- Discovery: does it ever write two living rows with one `native_id` for a connection?
- Not tried on the real database yet, only on an empty copy of its schema.

More: [backend/README.md](backend/README.md), [backend/docs/DATA.md](backend/docs/DATA.md), [backend/docs/SCHEMA.md](backend/docs/SCHEMA.md).
