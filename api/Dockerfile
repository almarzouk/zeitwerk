# syntax=docker/dockerfile:1
# Build: static Go binaries for the API and the demo seeder.
FROM golang:1.27-alpine AS build
WORKDIR /src
ENV CGO_ENABLED=0 GOFLAGS=-trimpath
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN go build -ldflags="-s -w" -o /out/api ./cmd/api \
 && go build -ldflags="-s -w" -o /out/seed ./cmd/seed

# Run: distroless, no shell, fixed non-root user (65532).
FROM gcr.io/distroless/static-debian12:nonroot AS prod
COPY --from=build /out/api /out/seed /app/
COPY --from=build /usr/local/go/lib/time/zoneinfo.zip /zoneinfo.zip
ENV ZONEINFO=/zoneinfo.zip TZ=Europe/Berlin HTTP_ADDR=:8080 APP_ENV=production
USER nonroot:nonroot
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD ["/app/api", "healthcheck"]
ENTRYPOINT ["/app/api"]
