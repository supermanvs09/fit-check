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

- ITDR: the `CREATE TABLE` statements are missing. Is there a description column in `itdr_test_correlated_incidents`? Until then column names are tried, and a missing one stays empty.
- Discovery: does it ever write two living rows with one `native_id` for a connection?
- Not tried on the real database yet, only on an empty copy of its schema.

More: [backend/README.md](backend/README.md), [backend/docs/DATA.md](backend/docs/DATA.md), [backend/docs/SCHEMA.md](backend/docs/SCHEMA.md).
