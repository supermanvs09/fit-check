# NHI Security: backend

Finds every identity that signs in without being a person (roles, service accounts, applications, workloads, keys, tokens, secrets and certificates), scores it, says how to fix what is wrong, carries out approved fixes and proves them with the next read. For AWS, Entra ID, Okta, PingOne, Kubernetes, Kong, Jenkins, Vault, GitHub, Kafka, PostgreSQL and RabbitMQ, with a schema of its own for every tenant.

One Go program, `nhi`: sign-in, API, readers, posture engine, one-click fixes and worker. It needs PostgreSQL 16 or newer and nothing else.

| Folder | What |
|---|---|
| `cmd/nhi/` | the program and its commands |
| `internal/api/` | every address of the API |
| `internal/authn`, `authz` | sign-in, sessions, roles |
| `internal/connectors/` | reads the platforms |
| `internal/engine`, `catalog` | guardrails, scores, findings |
| `internal/fixer/` | the only part that changes anything on a platform |
| `internal/worker/` | reads on time, finds what is unusual, carries out fixes |
| `migrations/` | the schema; it is inside the program too |
| `docs/` | [API](docs/API.md), [schema](docs/SCHEMA.md), [security](docs/SECURITY.md), [where the data comes from](docs/DATA.md), [attack story](docs/ATTACKS.md), [collectors](docs/COLLECTORS.md), [licences](docs/LICENCES.md) |

## Start it on your database

1. **Settings.** Copy `.env.example` to `.env` and fill in the first block: `NHI_DB_HOST`, `NHI_DB_NAME`, `NHI_DB_USER`, `NHI_DB_PASSWORD`, `NHI_JWT_SECRET` and `NHI_PUBLIC_URL`. The names are those of the backend before this one.

2. **Once: add the tables of this service.** Your schema holds what discovery, the monitor and the scanners write. It has no tables for sessions, the audit log, plans, approvals, investigations and reports, because those come from this service.

   ```sh
   docker compose run --rm migrate -workspace acme -print   # read the SQL first, nothing is changed
   docker compose run --rm migrate -workspace acme          # one company; without -workspace all of them
   ```

   `acme` is the `slug` of the company in `on_prem_tenant_records.tenant`. Take a backup first, or try it on a copy. The database user has to own the tables of discovery for this step.

3. **Start.**

   ```sh
   docker compose up -d --build                     # API on http://localhost:8080
   docker compose --profile web up -d --build       # and the dashboard on http://localhost:3000, from ../nhi-frontend
   ```

Starting never changes the tables of your database. A company that has not been prepared is left alone, and the log says which one it is. After an update of this service, step 2 has to be done again; what is there already is skipped.

What step 2 does to a schema: it makes new tables, and adds columns to `platform_connection`, `principal`, `credential`, `entitlement`, `binding`, `resource`, `secret_finding`, `sync_run` and `dashboard_user`. They are empty or have a default, so the programs that write there go on working. `principal_id` may be empty afterwards in `credential` and `entitlement`. Some indexes are added, and a few of them allow no duplicates, such as two living rows for one `native_id` of a connection; the step stops without changing anything if there are such rows. No row is deleted. The tables of the NHI monitor, the secret scanner, the threat detection and your posture scanner (`ispm_*`) are not altered. Everything is listed in [docs/SCHEMA.md](docs/SCHEMA.md).

A company that is not in the registry yet, and accounts:

```sh
docker compose run --rm api tenant add -slug acme -name "Acme" -schema acme_app
docker compose run --rm api user add -workspace acme -email you@acme.com -name "Your Name" -role admin
```

`-schema` names a schema that exists; without it a new one is made. Add `-tenant` when the data names more than one company.

## Without a database of your own

`docker-compose.local.yml` adds an empty PostgreSQL. `NHI_DB_USER` and `NHI_DB_PASSWORD` may then be anything.

```sh
docker compose -f docker-compose.yml -f docker-compose.local.yml run --rm migrate
docker compose -f docker-compose.yml -f docker-compose.local.yml run --rm api demo     # two example companies, prints how to sign in
docker compose -f docker-compose.yml -f docker-compose.local.yml --profile web up -d --build
```

## Start it for development

You need Go 1.27. The program reads `.env` in the folder it is started in.

```sh
go run ./cmd/nhi migrate -workspace acme     # once
go run ./cmd/nhi serve                       # port 8080
```

## What is there and what is missing

```sh
nhi check -workspace acme
```

It names, page by page, how many rows there are, how old they are and which service has to fill them. The same list in words is in [docs/DATA.md](docs/DATA.md); what is added, and why, in [docs/SCHEMA.md](docs/SCHEMA.md).

## Test it

```sh
export NHI_TEST_DATABASE_URL="postgres://USER:PASSWORD@localhost:5432/nhi_test?sslmode=disable"
go vet ./... && go test ./...
```

The tests need the database. They make schemas of their own in it and remove them again.

## Before going live

- **Six platforms are read by this service itself:** Kubernetes, Kong, Jenkins, Vault, PostgreSQL and RabbitMQ. **AWS, Entra, Okta, PingOne, GitHub and Kafka need a collector outside of it**, such as your AWS scanner. Their tables, guardrails, pages and fixes are here; [docs/COLLECTORS.md](docs/COLLECTORS.md) says what a collector has to write.
- **Neither the readers nor the one-click fixes have run against a real installation yet.** They are tested against recorded and simulated answers in the format of each platform. Try them on a test account first.
- One-click fixes are off until somebody switches them on for a connection, with an access of their own. See [docs/SECURITY.md](docs/SECURITY.md).
- Set `NHI_INSECURE_COOKIE=false` and serve it over HTTPS.
- Activity is kept in PostgreSQL, in monthly partitions. If yours stays in ClickHouse, see the note in [docs/SCHEMA.md](docs/SCHEMA.md#activity).
