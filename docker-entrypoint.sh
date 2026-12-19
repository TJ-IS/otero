#!/bin/sh
set -eu

if [ "$#" -gt 0 ]; then
  exec /app/otero-go "$@"
fi

mkdir -p /app/data/storage

/app/otero-go seed

OTERO_HOST=127.0.0.1 OTERO_PORT=8090 \
  /app/otero-go serve &
GO_PID=$!

cleanup() {
  kill "${WEB_PID:-}" "$GO_PID" 2>/dev/null || true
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

wait_for_health "Go API" http://127.0.0.1:8090/health

echo "Otero ready, starting React Router..."
(
  cd /app/web
  OTERO_GO_ORIGIN="${OTERO_GO_ORIGIN:-http://127.0.0.1:8090}" \
    HOST="${HOST:-0.0.0.0}" PORT="${PORT:-3000}" \
    exec node server.mjs
) &
WEB_PID=$!

# Run until any process exits, then let the trap terminate the rest.
while kill -0 "$GO_PID" 2>/dev/null &&
  kill -0 "$WEB_PID" 2>/dev/null; do
  sleep 2
done

echo "One Otero process exited; shutting down the container" >&2
cleanup
wait "$WEB_PID" 2>/dev/null || true
exit 1
