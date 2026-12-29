# The schema, and what was corrected

Your draft had three sources: the `acme_app` DDL, the table document (*ISPM for every IdP*) and the discovery API spec. They were taken as they are where they agree. This page lists everything that differs, and why.

Migrations are in `backend/migrations`. Each can run twice, is recorded with a checksum, and works on an empty schema as well as on `acme_app`. Tests (`internal/store/upgrade_test.go`, and `TestOnTopOfTheRealSchema` in `internal/setup` for the schema of December 2026) load your DDL with rows in it, upgrade it and check that nothing is lost.

## Where things live

| Schema | Tables |
|---|---|
| Registry, `on_prem_tenant_records` | `tenant`, `dashboard_user`, `user_session`, `refresh_token`, `sso_state`, `audit_log` |
| One schema per workspace (`tenant.db_name`) | Discovery, posture (`ispm_*`), remediation, activity, and what people save in the dashboard |

A new platform needs rows in `ispm_subject_types` and in the rule catalogue. It needs no new table or column.

## Discovery tables

| Table | Added or changed | Why |
|---|---|---|
| all | unique index on (`connection_id`, `native_id`) for live rows | the draft let the same object be written twice; every sync would have doubled it |
| `platform_connection` | `environment`, `settings`, `sync_interval_minutes`, `last_error`, `last_checked_at`, `check_result`, `created_by`, `deleted_at` | the connection pages need a schedule, a result and a reason when something fails |
| `platform_connection` | unique (`tenant_id`, `platform`, `scope_type`, `scope_id`) | one system is connected once |
| `sync_run` | `tenant_id`, `objects_deleted`, `requested_by`, `locked_until`; one open run per connection | it was the only table without a tenant; the rest lets several collectors share one queue |
| `credential` | `platform`, `display_name`, `owner_team`, `owner_contact`, `region`, `first_seen`, `last_seen`, `last_sync_run_id`, `deleted_at`, `content_hash` | the API spec asks for "non-deleted" credentials, but there was no `deleted_at`, so a removed key looked alive forever; a secret without an owner had no platform |
| `principal` | `environment`, `region` | used by filters and by the internet checks |
| `directory_group`, `resource` | `first_seen`, `last_seen`, `last_sync_run_id`, `content_hash`; `resource` also `deleted_at`, `is_public`, `owner_team`, `region` | changes and removals could not be told |
| `group_member`, `role_assignment`, `entitlement`, `binding` | `last_sync_run_id`; `last_used_at` on the last two; `sessions` on `binding` | a right that is taken away must end; unused rights are a check |
| `entitlement` | check: it belongs to a principal **or** a role, never both or neither | the draft made both optional |
| `role_assignment` | check: `assignee_type` is `principal` or `group` | |
| `secret_finding` | `code_host`, `branch`, `secret_type`, `severity`, `redacted`, `verification`, `in_history`, `confidence`, and the decision with its author | the exposure page; only a piece of the secret is ever kept |
| **`object_change`** (new) | before and after of every changed field, for every kind of object | `principal_version` keeps the history of principals only |
| **`code_repository`** (new) | what was scanned, and when | "nothing found" is not "never scanned" |

## Posture tables

They follow P2 to P20 of your document, with the new names (`subject_*`). Differences:

| Table | Difference | Why |
|---|---|---|
| `ispm_subject_checks` | the source of an inherited result is part of the key | an application can use two roles that fail the same rule; (subject, rule) could hold only one |
| `ispm_nhi_dashboard_cache` | one JSON object per category instead of one column per category | the draft added columns while the engine runs; a new platform should not need `ALTER TABLE` |
| `ispm_rule_weights` | `check_title` | a check that passes should not read like a problem |
| `ispm_subject_links` | relation `can_reach` | the access graph, from an identity to a resource |
| `ispm_scope_registry` | key is (`platform`, `scope_id`) | one outside account has one level of trust |
| `ispm_schema_migrations` (P1) | is `schema_migration` in the registry | one list for all schemas |
| Jira and e-mail tables (P19) | not made | nothing in this version uses them |

**Scoring** stays as you described it: each subject starts at 100; critical costs 30, high 16, medium 9, low 4 points. 80 and more is healthy, 60 fair, 40 poor, below that critical. The score of the workspace is the mean of its subjects. One role with a problem used by four applications is one finding, four affected subjects and four inherited checks.

**Only machines are scored.** People are listed, because they hold roles too, but have no score.

**Rule numbers are new.** The numbers in your document (`IAM-05`, `SEC-01` …) belong to the `ispm-worker`, which was not among the files. The rules here are `AWS-100`, `K8S-200` and so on. The same last number means the same problem on every platform. If the old numbers have to stay, they can be mapped in `internal/catalog/rules.go`.

### Beside your own posture scanner

When a schema already holds the results of the ISPM engine (`ispm_nhi_findings` with a `uuid` as its key), its tables are left as they are and ours are made as `console_ispm_*`. `internal/store/posture.go` does the naming, `internal/engine/scanner.go` the taking over:

- connections that the scanner has scored are not scored again here; the others are;
- its findings, guardrails, results, scores, links and history are taken over when it has finished a scan (`COMPLETED` or `PARTIAL`), looked for every 30 seconds;
- its categories are matched to ours; `COVERED` counts as met;
- a decision made in the dashboard is written into its finding, with a row in its `ispm_finding_history`.

## NHI monitor

`events`, `baselines`, `baseline_values`, `baseline_decisions`, `rules`, `alerts`, `alert_events` and `monitor_state` are only ever read. Every query is bound to the connections of the company.

## Remediation, activity and dashboard

| Tables | For |
|---|---|
| `remediation_guides`, `_plans`, `_approvals`, `_events` | from a finding to a reviewed, carried out and proven fix |
| `activity_event` (monthly partitions), `behaviour_baseline`, `behaviour_anomaly` | what identities do, what is normal for them and what is not |
| `alert`, `investigation`, `_subject`, `_note`, `report`, `user_settings`, `owner_assignment` | what people see and decide in the dashboard |

An owner that a person sets wins over the one from a tag, and the next sync does not overwrite it.

### Activity

Your document says activity stays in ClickHouse. The files held no connection or table for it, so this version keeps it in PostgreSQL. Everything that reads it goes through `activity_event`: the pages in `internal/api/behave.go` and the learning in `internal/behaviour`. To keep ClickHouse, load the events from there into this table, or replace the queries in those two places.

## Accounts

| Table | Added | Why |
|---|---|---|
| `dashboard_user` | `full_name`, `created_at`, `created_by`, `password_changed_at`, `must_change_password`, second-step fields; unique (`tenant_id`, lower(`email`)) | the API spec returns names the table did not have; the same address may exist in several workspaces, but once in each |
| `tenant` | unique `slug` and `db_name`, checks on both | two workspaces may never share a data schema |
| `user_session` | `example_id` | a session can look at the example company; it is a workspace with a schema of its own, never rows in yours |

## Things that did not agree with each other

| Where | What | Taken |
|---|---|---|
| API spec | `PASSWORD_NOT_ENCRYPTED` is 400 in one place and 401 in another | 400: the request is wrong, not the person |
| API spec | `age_days` is counted from `first_seen`, which `credential` did not have | identities: from `first_seen`, as written; credentials: from `created_at_source`, because the age of a key is not the time since we first saw it |
| Spec and DDL | registry schema `…_record` or `…_records` | `on_prem_tenant_records`; can be set with `NHI_REGISTRY_SCHEMA` |
| Login page and flow | the flow needs a `slug`, the login page does not ask for it | see [SECURITY.md](SECURITY.md#signing-in) |
