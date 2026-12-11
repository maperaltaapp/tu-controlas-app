#!/usr/bin/env bash
set -euo pipefail
B=$(realpath ../tc-pg-restore-runtime/node_modules/@embedded-postgres/linux-x64/native)
export USER=$(id -un)
for n in libicudata libicui18n libicuuc; do ln -sf "$n.so.60.2" "$B/lib/$n.so.60"; done
export LD_LIBRARY_PATH="$B/lib"
D=$(mktemp -d /tmp/tc-jornal-pg.XXXXXX)
port=54841
export TC_JORNAL_QA_PG_MODULE=$(realpath ../tc-pg-restore-runtime/node_modules/pg) TC_JORNAL_QA_POSTGRES="postgresql://127.0.0.1:$port/postgres"
"$B/bin/postgres" --version
"$B/bin/initdb" -D "$D/data" --auth=trust --locale=C --encoding=UTF8 >"$D/init.log" 2>&1 || { cat "$D/init.log"; exit 1; }
trap '"$B/bin/pg_ctl" -D "$D/data" -m fast stop >/dev/null 2>&1 || true' EXIT
"$B/bin/pg_ctl" -D "$D/data" -l "$D/server.log" -o "-h 127.0.0.1 -k '' -p $port -F" -w start || { cat "$D/server.log"; exit 1; }
node test-jornal-estimates-db.cjs
