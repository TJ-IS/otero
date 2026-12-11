#!/bin/sh
set -eu

mkdir -p /app/data/storage

node src/db/migrate.js
node src/db/seed.js

OTERO_HOST=127.0.0.1 OTERO_PORT=8091 NODE_ENV=production \
  node src/index.js --serve &
NODE_PID=$!

OTERO_HOST=127.0.0.1 OTERO_PORT=8090 \
  OTERO_OPERATIONS_ORIGIN=http://127.0.0.1:8091 \
  /app/otero-go &
GO_PID=$!

cleanup() {
  kill "${WEB_PID:-}" "$NODE_PID" "$GO_PID" 2>/dev/null || true
}
trap cleanup INT TERM EXIT

wait_for_health() {
  name=$1
  url=$2
  count=0
  while [ "$count" -lt 60 ]; do
    if node -e "fetch(process.argv[1]).then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))" "$url"; then
      return 0
    fi
    count=$((count + 1))
    sleep 1
  done
  echo "$name did not become healthy" >&2
  return 1
}

wait_for_health "Node operations service" http://127.0.0.1:8091/health
wait_for_health "Go API" http://127.0.0.1:8090/health

echo "Otero ready, starting Next.js..."
(
  cd /app/web
  HOSTNAME=0.0.0.0 PORT=3000 exec node server.js
) &
WEB_PID=$!

# Run until any process exits, then let the trap terminate the rest.
while kill -0 "$NODE_PID" 2>/dev/null &&
  kill -0 "$GO_PID" 2>/dev/null &&
  kill -0 "$WEB_PID" 2>/dev/null; do
  sleep 2
done

echo "One Otero process exited; shutting down the container" >&2
cleanup
wait "$WEB_PID" 2>/dev/null || true
exit 1
