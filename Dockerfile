FROM node:22-alpine AS node-deps
WORKDIR /app
RUN apk add --no-cache python3 make g++
COPY package*.json ./
RUN npm ci --omit=dev

FROM node:22-alpine AS web-deps
WORKDIR /app/web-mui
COPY web-mui/package*.json ./
RUN npm ci

FROM node:22-alpine AS web-build
WORKDIR /app/web-mui
COPY --from=web-deps /app/web-mui/node_modules ./node_modules
COPY web-mui/ ./
COPY scripts/check-glass.mjs /app/scripts/
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run check:ui && npm run build

FROM golang:1.26-alpine AS go-build
ARG GOPROXY=https://proxy.golang.org,direct
ENV GOPROXY=${GOPROXY}
WORKDIR /src/server
COPY server/go.mod server/go.sum ./
RUN go mod download
COPY server/ ./
RUN CGO_ENABLED=0 go build -mod=readonly -trimpath -ldflags='-s -w' -o /out/otero ./cmd/otero

FROM node:22-alpine
RUN apk add --no-cache ca-certificates
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=node-deps /app/node_modules ./node_modules
COPY package*.json ./
COPY src/ src/
COPY server/internal/store/sql/ server/internal/store/sql/
COPY target_dois.txt target_dois.txt
COPY --from=go-build /out/otero /app/otero-go
COPY --from=web-build /app/web-mui/.next/standalone /app/web
COPY --from=web-build /app/web-mui/.next/static /app/web/.next/static
COPY --from=web-build /app/web-mui/public /app/web/public
RUN mkdir -p data/storage
COPY docker-entrypoint.sh /usr/local/bin/
RUN chmod +x /usr/local/bin/docker-entrypoint.sh
EXPOSE 3000
VOLUME ["/app/data"]
ENTRYPOINT ["docker-entrypoint.sh"]
CMD []
