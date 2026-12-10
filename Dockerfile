# One image with all four services. The Deployment picks the binary, e.g. /fv-mitglied serve.
FROM node:22-bookworm AS web
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM golang:1.27-bookworm AS go
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
COPY --from=web /src/web/ ./web/
RUN for s in membership:fv-mitglied care:fv-betreuung documents:fv-dokumente surveys:fv-abfragen; do \
      CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/${s#*:} ./cmd/${s%%:*} || exit 1; \
    done

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=go /out/ /
USER 65532:65532
