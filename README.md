# Deep Algorithms: identity security for machines

One dashboard for every identity that signs in without being a person: roles, service accounts, applications, workloads, keys, tokens, secrets and certificates. On AWS, Entra ID, Okta, PingOne, Kubernetes, Kong, Jenkins, Vault, GitHub, Kafka, PostgreSQL and RabbitMQ.

It reads the platforms, scores what it finds with 229 checks, says how to fix each problem, and proves the fix with the next read. It never changes anything on a platform.

| Folder | What |
|---|---|
| `backend/` | Go service: sign-in, API, readers, posture engine, worker. One program, `nhi` |
| `frontend/` | Next.js dashboard, in the same design as the AI CMO |
| `deploy/` | Docker files |
| `docs/` | [Schema](docs/SCHEMA.md), [API](docs/API.md), [collectors](docs/COLLECTORS.md), [security](docs/SECURITY.md), [design](docs/DESIGN.md), [licences](docs/LICENCES.md) |

## Start it with Docker

```sh
cp .env.example .env
sh scripts/make-secrets.sh
docker compose -f deploy/docker-compose.yml --env-file .env up -d --build

# the first workspace and its administrator (asks for a password)
docker compose -f deploy/docker-compose.yml --env-file .env run --rm api tenant add -slug acme -name "Acme"
docker compose -f deploy/docker-compose.yml --env-file .env run --rm api user add -workspace acme -email you@acme.com -name "Your Name" -role admin
```

Open http://localhost:3000. To look around with example data first, press **Open the example company** on the empty start page. Or run `... run --rm api demo` instead of making a workspace. It adds two and prints how to sign in.

## Start it for development

You need Go 1.27, Node 22 and PostgreSQL 16 or newer.

```sh
sh scripts/make-secrets.sh        # makes .env
set -a; . ./.env; set +a
export NHI_DATABASE_URL="postgres://USER:PASSWORD@localhost:5432/nhi?sslmode=disable" NHI_DEV=true

cd backend && go run ./cmd/nhi migrate && go run ./cmd/nhi demo && go run ./cmd/nhi serve    # port 8080
cd frontend && npm ci && npm run dev                                                          # port 3000
```

The dashboard finds the API through `API_URL` (default `http://localhost:8080`). For a production build it is fixed at build time: `API_URL=http://api:8080 npm run build`.

## Use it on your existing schema

`acme_app`, or any schema with the first draft of the tables, can become a workspace. The migration adds what is missing and keeps every row:

```sh
nhi tenant add -slug acme -name "Acme" -schema acme_app
```

Take a backup first. What is added, and why, is in [docs/SCHEMA.md](docs/SCHEMA.md).

## Test it

```sh
cd backend
export NHI_TEST_DATABASE_URL="postgres://USER:PASSWORD@localhost:5432/nhi_test?sslmode=disable"
go vet ./... && go test ./...

cd ../frontend
npx tsc --noEmit && npx eslint src && npm run build
```

The backend tests need the database. They make schemas of their own in it and remove them again.

## What to know before going live

- **Six platforms are read by this service itself:** Kubernetes, Kong, Jenkins, Vault, PostgreSQL and RabbitMQ. **AWS, Entra, Okta, Ping, GitHub and Kafka need a collector outside of it**, such as your AWS scanner. Their tables, checks, pages and fixes are here; [docs/COLLECTORS.md](docs/COLLECTORS.md) says what a collector has to write.
- **No reader has been run against a real installation yet.** They are tested against recorded answers in the format of each platform.
- Set `NHI_INSECURE_COOKIE=false` and serve it over HTTPS.
- Activity is kept in PostgreSQL, in monthly partitions. If yours stays in ClickHouse, see the note in [docs/SCHEMA.md](docs/SCHEMA.md#activity).
