# New tables, migration and setup, in short

## How the backend reads your tables

The token says which company it is. `db_name` in `on_prem_tenant_records.tenant` is the schema that is read. The browser cannot choose another one. Tables are looked for once a minute, so new ones appear without a restart. Nothing is copied.

| Page | Tables | Matched to the company by | Written back |
|---|---|---|---|
| Credential exposure | `secscan_findings`, `secscan_deep_findings`, `secscan_ledger_*`, `secscan_allowlist_*` | `client_id` = the connected account in `platform_connection` | `analyst_*` columns, `secscan_allowlist_dashboard` |
| Incident management | `itdr_test_*`, `itdr_findings` | `tenant_id`, where the table has it | resolved (status, who, when), analyst fields of `itdr_findings` |
| Genome | `events`, `baselines`, `baseline_values`, `rules`, `alerts` | `connection_id` through `platform_connection` | nothing |

- ITDR may be in another database: `NHI_ITDR_DB_NAME`. Another schema name or tenant id: `itdr_schema` and `itdr_tenant_id` in `tenant.settings`. The other tables have to be in the main database.
- `nhi check -workspace <slug>` shows what was found and what does not fit.

## Incident page: which table fills which tab

`…` stands for `itdr_test_`. All of these tables belong to the threat detection (ITDR). One incident is one row in `…correlated_incidents`; everything else is found by its `incident_id`.

| Mark | Meaning |
|---|---|
| **Known** | the ITDR document names this table and column |
| **Confirm** | the table is known, the name of the column is not. The backend tries the likely names; one that is not there leaves a blank |
| **Missing** | none of the documents we have names a table for it |

| Tab | Main table | Also read |
|---|---|---|
| Top of the page | `…correlated_incidents` | |
| Investigation | `…alerts` | `…incident_activity`, `incident_assigns` |
| Mitigation | `…incident_mitigations` | `…incident_activity` |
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
| Detected | the same: `first_seen` | Confirm |
| Resolved, by whom | the same: `resolved_at`, `resolved_by` | Confirm |
| False Positive | which value of `status` it writes, and where the reason goes | Missing |

### 1. Investigation

| On screen | Table and column | |
|---|---|---|
| Affected identity | `…alerts`: `actor_name`, `actor_email` | Known |
| Its platform (AD) | `…alerts` has no platform today; the ITDR plan adds it. Until then it is worked out from the rule | Confirm |
| Rule number | `…alerts`: `rule_id` | Confirm |
| Timeline: technique, severity | `…alerts`: `mitre_id`, `technique_name`, `severity` | Known |
| Timeline: time, title, text | `…alerts`: `first_seen`, `rule_name`, `description` | Confirm |
| Timeline: source (Authentication, Honeypot) | `…alerts`: `log_source` or `rule_category` | Confirm |
| Timeline: machine | `…alerts`: `entities` (JSON) | Known, its keys to confirm |
| SLA breached | worked out from `priority`, first time and `status` | Missing: the hours for each priority |
| Owner | `incident_assigns`: `user_id`, `assigned_at`. Our dashboard keeps its own in `incident_owner` | Known |
| Guided investigation, the steps | fixed text, no table needed | |
| Guided investigation, what is ticked, by whom, when | | Missing: a small table of ours |

### 2. Mitigation

| On screen | Table and column | |
|---|---|---|
| Pending or done | `…incident_mitigations`: `status` (`EXECUTED` is done) | Known |
| Automated or manual | the same: `is_automatic` or `execution_mode` | Confirm |
| Name, text, target | the same: `action_name`, `description`, `target_name` | Confirm |
| Time, by whom, result | the same: `executed_at`, `executed_by`, `result` | Confirm |
| Cannot be resolved yet | counted: every row of the incident that is not `EXECUTED` | Known |
| Confirm & Execute | carried out by the ITDR backend, which writes the result and a row in `…incident_activity`. Our dashboard only marks an action as done by hand, in `incident_by_hand` | Known |
| Not required, by an admin | which `status`, and the reason | Missing |
| Observed in logs (event 4724 and so on) | the link from a mitigation to the log event that proves it | Missing |
| Playbook, ticket number | | Missing |

### 3. MITRE Attack Map

| On screen | Table and column | |
|---|---|---|
| Confirmed steps | `…alerts`: `mitre_id`, `technique_name`, in the order of `first_seen` | Known, the time to confirm |
| Current | the last of them | Known |
| Possible next | not in the database. Our dashboard has its own list of attacks, see [ATTACKS.md](backend/docs/ATTACKS.md) | |

### 4. Blast Radius

The ITDR document says that this tab reads no incident table: a separate service asks Active Directory live. We cannot reach that service, so our dashboard works it out from the tables.

| On screen | Table and column | |
|---|---|---|
| Compromised | `…alerts`: `actor_name`, and the source machine in `entities` | Known |
| Confirmed impact | `…alerts`: the target in `entities` | Known |
| Spread from there | `…movement_hops`: source, target, account, time | Confirm |
| Reachable, not yet observed | `principal` for the account, `ispm_subject_links` for what it can reach. Only for accounts that discovery has read | Known |
| Contained | worked out: a mitigation with `EXECUTED` whose target is this account or machine | Confirm |
| Evidence window | worked out from the first and the last event. The picture shows 24 hours before and 6 hours after | Missing: the rule for it |
| Suspected | what makes something suspected | Missing |
| Verified unaffected | who or what verified it | Missing |
| Telemetry events in window | the older `itdr_events` may hold them, but the ITDR document asks us not to build on it | Missing |

### 5. Triggered Events

| On screen | Table and column | |
|---|---|---|
| Time | `…alerts`: `first_seen` | Confirm |
| Event text | `…alerts`: `description`, otherwise `rule_name` | Confirm |
| How many times | `…alerts`: `occurrence_count` | Known |
| Addresses, machine | `…alerts`: `entities` | Known, its keys to confirm |
| Event ID (1644, 4769, 4624) | a column of its own, or only inside the text? | Confirm |

### 6. Alerts Raised

| On screen | Table and column | |
|---|---|---|
| Notification | `…incident_activity`: `message` or `activity_type` | Confirm |
| Timeline | the same: `created_at` | Confirm |
| Completed, In Progress | the same: is there a `status`? | Missing |

The bell uses another table, `incident_notifications`. It is not what this tab shows.

### What we need from the ITDR team

1. The `CREATE TABLE` of `…correlated_incidents`, `…alerts`, `…incident_mitigations`, `…incident_activity` and `…movement_hops`. That settles every "Confirm".
2. One example of `entities`.
3. Where these are stored, or that they are not yet: False Positive, Not required, Observed in logs, playbook and ticket, SLA hours, status of a notification, suspected and verified unaffected.

## Why a migration, and what it does

The dashboard saves things of its own: sessions, audit log, fixes, approvals, investigations, reports, incident notes. Measured on the schema of `schema_info.txt`:

- 55 new tables
- 64 optional columns in 9 tables: `platform_connection`, `principal`, `credential`, `entitlement`, `binding`, `resource`, `secret_finding`, `sync_run`, `dashboard_user`
- `principal_id` may be empty afterwards in `credential` and `entitlement`
- no row and no column is removed
- the tables of the secret scanner, ITDR, the genome monitor and `ispm_*` are not altered

It runs only when it is called, never at a start. Afterwards one connection cannot have two living rows with the same `native_id`. If there are such rows already, it stops and leaves the schema of the company as it was.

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

- ITDR: the three points under [What we need from the ITDR team](#what-we-need-from-the-itdr-team). And is there a description column in `itdr_test_correlated_incidents`?
- Discovery: does it ever write two living rows with one `native_id` for a connection?
- Not tried on the real database yet, only on an empty copy of its schema.

More: [backend/README.md](backend/README.md), [backend/docs/DATA.md](backend/docs/DATA.md), [backend/docs/SCHEMA.md](backend/docs/SCHEMA.md).
