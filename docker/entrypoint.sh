#!/bin/sh
# Starts as root only to make the mounted data folder writable, then runs the app as the unprivileged "node" user.
set -e
if [ "$(id -u)" = "0" ]; then
  mkdir -p "$LIBRARY_DATA_DIR"
  chown -R node:node "$LIBRARY_DATA_DIR"
  exec su-exec node "$@"
fi
exec "$@"
