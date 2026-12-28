# NHI Security

| Folder | What |
|---|---|
| [`backend/`](backend/README.md) | Go service: sign-in, API, readers, posture engine, one-click fixes, worker |
| [`frontend/`](frontend/README.md) | Next.js dashboard |
| [`example/`](example/README.md) | what is laid over the dashboard to make the one with example data |

`scripts/pack.sh <folder>` makes the three packages: `nhi-backend.zip`, `nhi-frontend.zip` and `nhi-example.zip`. Each starts by itself and has a README, a Dockerfile and a docker-compose.yml.

`example/record.mjs` records the example company again after the backend has changed: `EXAMPLE_PASSWORD=… API=http://localhost:8080 node example/record.mjs`.
