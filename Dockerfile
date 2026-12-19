FROM node:22-alpine AS web-deps
WORKDIR /app/web
COPY web/package*.json ./
RUN npm ci

FROM node:22-alpine AS web-prod-deps
WORKDIR /app/web
COPY web/package*.json ./
RUN npm ci --omit=dev

FROM node:22-alpine AS web-build
WORKDIR /app/web
COPY --from=web-deps /app/web/node_modules ./node_modules
COPY web/ ./
COPY server/internal/catalog/ /app/server/internal/catalog/
COPY scripts/check-glass.mjs /app/scripts/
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
COPY target_dois.txt target_dois.txt
COPY --from=go-build /out/otero /app/otero-go
COPY --from=web-prod-deps /app/web/node_modules ./web/node_modules
COPY --from=web-build /app/web/build ./web/build
COPY --from=web-build /app/web/public /app/web/public
COPY web/package.json web/server.mjs ./web/
RUN mkdir -p data/storage && ln -s /app/otero-go /usr/local/bin/otero
COPY docker-entrypoint.sh /usr/local/bin/
RUN chmod +x /usr/local/bin/docker-entrypoint.sh
EXPOSE 3000
VOLUME ["/app/data"]
ENTRYPOINT ["docker-entrypoint.sh"]
CMD []
