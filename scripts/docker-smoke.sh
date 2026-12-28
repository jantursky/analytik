#!/usr/bin/env bash
# Builds the Docker template with the packed library (run `bun run build:lib` first), starts it with Postgres through
# compose and with SQLite on its own, and requests the health route, the dashboard and the tracker from each.
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d)
trap 'docker compose -f "$work/compose.yaml" --project-directory "$work" down -v >/dev/null 2>&1 || true; docker rm -f analytik-smoke-sqlite >/dev/null 2>&1 || true; rm -rf "$work"' EXIT

cp -R "$root/packages/analytik/templates/docker/." "$work/"
tarball=$(cd "$root/packages/analytik" && npm pack --silent --pack-destination "$work")
secrets="ADMIN_PASSWORD=smoke-test-password
SESSION_SECRET=0123456789abcdef0123456789abcdef0123456789abcdef
POSTGRES_PASSWORD=smoke"
printf '%s\n' "$secrets" > "$work/.env"

check() {
  local base=$1 label=$2
  for _ in $(seq 1 30); do curl -fsS "$base/api/health" > /dev/null 2>&1 && break; sleep 2; done
  health=$(curl -fsS "$base/api/health")
  echo "$label health: $health"
  echo "$health" | grep -q '"ok":true'
  curl -fsS "$base/" | grep -qi '<title>'
  curl -fsS "$base/js/analytik.js" | grep -q .
  curl -fsS -D - -o /dev/null -H 'accept-encoding: gzip' "$base/" | grep -qi '^content-encoding: gzip'
  login=$(curl -sS -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' \
    -d '{"password":"wrong"}' "$base/api/auth/login")
  echo "$label wrong password: $login"
  test "$login" = 401
}

ANALYTIK_TARBALL=$tarball docker compose --project-directory "$work" up -d --build --wait --wait-timeout 180
check http://127.0.0.1:3000 postgres
grep -q postgres <(curl -fsS http://127.0.0.1:3000/api/health)
# The container starts its scheduled work by itself.
for _ in $(seq 1 30); do
  docker compose --project-directory "$work" logs analytik | grep -q 'scheduled work done' && break
  sleep 2
done
docker compose --project-directory "$work" logs analytik | grep 'scheduled work done'
docker compose --project-directory "$work" down -v

docker build -q --build-arg "ANALYTIK_TARBALL=$tarball" -t analytik-smoke "$work"
docker run -d --name analytik-smoke-sqlite -p 127.0.0.1:3001:3000 --env-file "$work/.env" analytik-smoke > /dev/null
check http://127.0.0.1:3001 sqlite
grep -q sqlite <(curl -fsS http://127.0.0.1:3001/api/health)
echo "docker smoke test passed"
