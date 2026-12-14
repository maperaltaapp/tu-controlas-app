#!/usr/bin/env bash
# Run only against new single-use loopback containers. Every suite creates its own roles.
set -euo pipefail
export CHROME_BIN="$(command -v google-chrome || command -v chromium)"
test -x "$CHROME_BIN"
root=$(mktemp -d /tmp/tc-restore.XXXXXXXX)
container=''
cleanup(){
  if [[ -n "$container" ]]; then docker rm -f "$container" >/dev/null; fi
  rm -rf -- "$root"
}
trap cleanup EXIT
npm install --ignore-scripts --prefix "$root" --no-fund --no-audit pg@8.16.3
export TC_WORK_RESTORE_QA_NODE_DIR="$root/node_modules"
export TC_WORK_RESTORE_PG_SOCKET=127.0.0.1
export TC_WORK_RESTORE_TEST_BETA=1
export POSTGRES_DB=tu_controlas_restore_ci POSTGRES_USER=restore_fixture
for suite in postgres-concurrent beta-contract-postgres app-postgres; do
  POSTGRES_PASSWORD=$(openssl rand -hex 32)
  export POSTGRES_PASSWORD
  container=$(docker run --rm -d -p 127.0.0.1::5432 -e POSTGRES_USER -e POSTGRES_PASSWORD -e POSTGRES_DB postgres:17.11)
  port=$(docker port "$container" 5432/tcp)
  [[ "$port" =~ ^127\.0\.0\.1:[0-9]+$ ]]
  export TC_WORK_RESTORE_PG_PORT="${port##*:}"
  for attempt in {1..40}; do
    if docker exec "$container" pg_isready -q -h 127.0.0.1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"; then break; fi
    sleep 1
  done
  docker exec "$container" postgres --version
  USER="$POSTGRES_USER" PGPASSWORD="$POSTGRES_PASSWORD" node "drafts/test-work-restore-$suite.cjs"
  docker rm -f "$container" >/dev/null
  container=''
done
