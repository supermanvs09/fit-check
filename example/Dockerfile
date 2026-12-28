# syntax=docker/dockerfile:1
# NHI Security: the dashboard with example data. It needs no backend and no database.
#
#   docker build -t nhi-example .
#   docker run --rm -p 3000:3000 nhi-example
#
# Everything it shows comes from public/example. The image holds no secrets.

# ── 1: build ────────────────────────────────────────────────────────────
FROM node:22-bookworm-slim AS build
WORKDIR /srv
ENV NEXT_TELEMETRY_DISABLED=1
# The dependencies first: this slow layer is reused until the lockfile changes.
COPY package.json package-lock.json ./
# Behind a company proxy with a certificate of its own: docker build --secret id=ca,src=ca.crt .
RUN --mount=type=cache,target=/root/.npm --mount=type=secret,id=ca,required=false \
    if [ -f /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca; fi; npm ci --no-audit --no-fund
COPY . .
RUN npm run build
# A build that made nothing should fail here, not in front of people.
RUN test -f .next/standalone/server.js

# ── 2: run ──────────────────────────────────────────────────────────────
FROM node:22-bookworm-slim
WORKDIR /srv
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build --chown=node:node /srv/.next/standalone ./
COPY --from=build --chown=node:node /srv/.next/static ./.next/static
COPY --from=build --chown=node:node /srv/public ./public
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD ["node", "-e", "fetch('http://127.0.0.1:3000/login').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "server.js"]
