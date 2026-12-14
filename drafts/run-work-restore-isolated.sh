#!/usr/bin/env bash
# Each test creates its own roles and synthetic auth schema in a new disposable cluster.
set -euo pipefail
pgbin=$(pg_config --bindir)
test -x "$pgbin/initdb"
test "$(id -u)" != 0
export USER="$(id -un)"
export CHROME_BIN="$(command -v google-chrome || command -v chromium)"
test -x "$CHROME_BIN"
root=$(mktemp -d /tmp/tc-restore.XXXXXXXX)
cleanup(){
  if [[ -f "$root/db/postmaster.pid" ]]; then
    "$pgbin/pg_ctl" -D "$root/db" -m fast -w stop || return 1
  fi
  rm -rf -- "$root"
}
trap cleanup EXIT
npm install --ignore-scripts --prefix "$root" --no-fund --no-audit pg@8.16.3
export TC_WORK_RESTORE_QA_NODE_DIR="$root/node_modules"
export TC_WORK_RESTORE_PG_SOCKET=127.0.0.1
export TC_WORK_RESTORE_PG_PORT=53489
export TC_WORK_RESTORE_TEST_BETA=1
"$pgbin/postgres" --version
for suite in postgres-concurrent beta-contract-postgres app-postgres; do
  "$pgbin/initdb" -D "$root/db" --auth=trust --encoding=UTF8 --locale=C >/dev/null
  "$pgbin/pg_ctl" -D "$root/db" -l "$root/server.log" -o "-h 127.0.0.1 -k $root -p $TC_WORK_RESTORE_PG_PORT" -w start
  "$pgbin/createdb" -h "$root" -p "$TC_WORK_RESTORE_PG_PORT" tu_controlas_restore_ci
  node "drafts/test-work-restore-$suite.cjs"
  "$pgbin/pg_ctl" -D "$root/db" -m fast -w stop
  rm -rf -- "$root/db"
done
