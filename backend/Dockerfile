# syntax=docker/dockerfile:1
# NHI Security: API, readers, posture engine and worker, in one program.
#
#   docker build -t nhi-backend .
#   docker run --rm -p 8080:8080 --env-file .env nhi-backend
#
# The image holds no secrets. Every one of them comes from the environment; .env.example lists them.

# ── 1: build ────────────────────────────────────────────────────────────
FROM golang:1.27-bookworm AS build
WORKDIR /src
# The dependencies first: this slow layer is reused until go.sum changes.
COPY go.mod go.sum ./
# Behind a company proxy with a certificate of its own: docker build --secret id=ca,src=ca.crt .
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=secret,id=ca,required=false \
    if [ -f /run/secrets/ca ]; then export SSL_CERT_FILE=/run/secrets/ca; fi; go mod download
COPY . .
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 GOFLAGS=-mod=readonly go build -trimpath -ldflags="-s -w" -o /nhi ./cmd/nhi

# ── 2: run ──────────────────────────────────────────────────────────────
# No shell and no package manager, only the program, certificates and time zones. The migrations are inside the program.
FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /nhi /nhi
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 CMD ["/nhi", "health"]
STOPSIGNAL SIGTERM
ENTRYPOINT ["/nhi"]
CMD ["serve"]
