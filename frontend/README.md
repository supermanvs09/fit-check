# NHI Security: dashboard

The dashboard for identities that are not people, on every platform. Next.js, React and Tailwind. It needs the backend; to look at it without one, use the package with example data.

## Start it with Docker

```sh
docker build -t nhi-frontend .
docker run --rm -p 3000:3000 -e API_URL=http://nhi-api:8080 nhi-frontend
```

Open http://localhost:3000. `API_URL` is the address of the backend as this container sees it. It is read when the container starts, so one image fits every environment. For a backend on your own machine: `API_URL=http://host.docker.internal:8080 docker compose up -d --build`. Backend, database and dashboard start together with the `docker-compose.yml` of the backend.

## Start it for development

You need Node 22.

```sh
cp .env.example .env.local     # says where the backend is
npm ci
npm run dev                    # port 3000
```

## Before a change goes in

```sh
npx tsc --noEmit && npx eslint src && npm run build
```

## Where things are

| Folder | What |
|---|---|
| `src/app/(app)/` | one folder for each page |
| `src/components/` | what pages are made of; `places.ts` is the menu, `ui.tsx` the building blocks |
| `src/lib/` | requests, hooks, words, formats |
| `src/proxy.ts` | passes `/api` on to the backend |
| `public/brand`, `public/icons` | logos |
| `docs/` | [design](docs/DESIGN.md), [licences](docs/LICENCES.md) |

The browser talks to this server only. The session cookie stays first-party, the access token is kept in memory, and the content security policy allows nothing from other sites.
