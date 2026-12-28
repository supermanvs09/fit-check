# syntax=docker/dockerfile:1
FROM golang:1.27-bookworm AS build
WORKDIR /src
COPY backend/go.mod backend/go.sum ./
# Behind a company proxy with its own certificate: docker build --secret id=ca,src=ca.crt …
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=secret,id=ca,required=false \
    if [ -f /run/secrets/ca ]; then export SSL_CERT_FILE=/run/secrets/ca; fi; go mod download
COPY backend ./
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /nhi ./cmd/nhi

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /nhi /nhi
EXPOSE 8080
ENTRYPOINT ["/nhi"]
CMD ["serve"]
