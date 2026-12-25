# ---------- Stage 1: build the web client ----------
FROM --platform=$BUILDPLATFORM node:22-alpine AS web-builder
ARG NPM_REGISTRY=https://registry.npmjs.org/
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund --registry="${NPM_REGISTRY}"
COPY web/ ./
RUN npm run build

# ---------- Stage 2: build the Go backend (static, pure-Go SQLite) ----------
FROM --platform=$BUILDPLATFORM golang:1.26-alpine AS backend-builder
ARG TARGETARCH
ARG MUSICX_VERSION
ARG GOPROXY=https://proxy.golang.org,direct
ENV GOPROXY="${GOPROXY}"
WORKDIR /src/backend
COPY backend/go.mod backend/go.sum ./
RUN go mod download
COPY VERSION ./
COPY backend/ ./
RUN VERSION_VALUE="${MUSICX_VERSION:-$(tr -d ' \r\n' < VERSION)}" \
    && GOARCH="${TARGETARCH:-$(go env GOARCH)}" CGO_ENABLED=0 GOOS=linux go build -trimpath \
        -ldflags="-s -w -X musicx/internal/server.Version=${VERSION_VALUE}" \
        -o /out/musicx ./cmd/musicx

# ---------- Stage 3: minimal runtime with FFmpeg ----------
FROM alpine:3.21
RUN apk add --no-cache ffmpeg ca-certificates tzdata \
    && addgroup -S musicx \
    && adduser -S -G musicx -h /app musicx

WORKDIR /app
COPY --from=backend-builder /out/musicx /app/musicx
COPY --from=web-builder /src/web/dist /app/web

RUN mkdir -p /data /media \
    && chmod -R a+rX /app/web \
    && chmod a+rx /app/musicx \
    && chown -R musicx:musicx /app /data /media

ENV MUSICX_ADDR=:8080 \
    MUSICX_DATA_DIR=/data \
    MUSICX_WEB_DIR=/app/web \
    MUSICX_MEDIA_DIR=/media \
    MUSICX_FFMPEG=/usr/bin/ffmpeg \
    MUSICX_FFPROBE=/usr/bin/ffprobe

USER musicx
EXPOSE 8080
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD wget -q -O /dev/null http://127.0.0.1:8080/api/v1/health || exit 1

ENTRYPOINT ["/app/musicx"]
