#!/bin/sh
# docker compose exec library library-passwd <name>     (see server/passwd.ts)
cd /app
set -- node --disable-warning=ExperimentalWarning server/passwd.ts "$@"
if [ "$(id -u)" = "0" ]; then exec su-exec node "$@"; fi
exec "$@"
