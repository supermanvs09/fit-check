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

## Start it with Docker

```sh
sh scripts/make-secrets.sh          # makes .env and fills it with fresh secrets
docker compose up -d --build        # database, migrations and API on http://localhost:8080

# the first workspace and its administrator (asks for a password)
docker compose run --rm api tenant add -slug acme -name "Acme"
docker compose run --rm api user add -workspace acme -email you@acme.com -name "Your Name" -role admin
```

With the dashboard beside it, on http://localhost:3000:

```sh
FRONTEND_DIR=../nhi-frontend docker compose --profile web up -d --build
```

To look around first, press **Open the example company** on the empty start page, or run `docker compose run --rm api demo`, which adds two companies (about a minute) and prints how to sign in at the end.

## Start it for development

You need Go 1.27 and PostgreSQL 16 or newer.

```sh
sh scripts/make-secrets.sh
set -a; . ./.env; set +a
export NHI_DATABASE_URL="postgres://USER:PASSWORD@localhost:5432/nhi?sslmode=disable" NHI_DEV=true
go run ./cmd/nhi migrate && go run ./cmd/nhi demo && go run ./cmd/nhi serve    # port 8080
```

## Use it on your existing schema

`acme_app`, or any schema with the first draft of the tables, can become a workspace. The migration adds what is missing and keeps every row:

```sh
nhi tenant add -slug acme -name "Acme" -schema acme_app
```

The name of the schema is the `db_name` of the company in `on_prem_tenant_records.tenant`. A company that is in the registry already needs no `tenant add`; `nhi migrate` prepares every one of them. Add `-tenant` when the data names more than one company.

Take a backup first. The tables of the NHI monitor and of your own posture scanner are not altered. What the scanner found is taken over after each of its scans, and a decision made here (accepted, suppressed, assigned) is written back into its finding.

Then ask what is there and what is missing:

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
