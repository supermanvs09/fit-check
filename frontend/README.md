# NHI Security: dashboard

The dashboard for identities that are not people, on every platform. Next.js, React and Tailwind. It needs the backend; to look at it without one, use the package with example data.

## Start it with Docker

```sh
docker build -t nhi-frontend .
docker run --rm -p 3000:3000 -e API_URL=http://nhi-api:8080 nhi-frontend
```

Open http://localhost:3000. `API_URL` is the address of the backend as this container sees it. It is read when the container starts, so one image fits every environment. For a backend on your own machine: `API_URL=http://host.docker.internal:8080 docker compose up -d --build`. Backend, database and dashboard start together with the `docker-compose.yml` of the backend.

Threat investigation can send large log files straight from the browser to S3, if your assessment service offers it. Then build with `--build-arg ASSESSMENT_S3_ORIGIN=https://my-bucket.s3.eu-west-1.amazonaws.com`; without it such files are blocked by the security header.

## Start it for development

You need Node 22.

```sh
cp .env.example .env.local     # says where the backend is
npm ci
npm run dev                    # port 3000
```

`npm run dev` is for changing the code. It makes each page the first time that page is opened, so the first visit takes about half a second longer. To judge the speed, or to show the dashboard to somebody, start the finished build, as the Dockerfile does:

```sh
npm run build && npm start     # port 3000
```

## Before a change goes in

```sh
npx tsc --noEmit && npx eslint src && npm run build
```

## Why a page opens without waiting

`src/lib/warm.ts` lists what each page asks first. The dashboard fetches that when the pointer rests on a link, and, while nothing else happens, for the tabs of the place somebody is in and for the menu. If you change the first request of a page, change its line there too. If you forget, the page still works, it only opens slower. Grey placeholders appear after 140 ms, so a quick answer shows no flash. Somebody who saves data in their browser gets no fetching ahead for the tabs and the menu.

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
