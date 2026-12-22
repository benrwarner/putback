#!/bin/sh
# Docker creates a missing ./data folder as root. Hand it to the unprivileged user, then stop being root.
set -e
DATA="${PARTWALL_DATA_DIR:-/data}"
if [ "$(id -u)" = 0 ]; then
  mkdir -p "$DATA"
  [ "$(stat -c %u "$DATA")" = 1000 ] || chown -R 1000:1000 "$DATA"
  exec setpriv --reuid=1000 --regid=1000 --clear-groups "$@"
fi
exec "$@"
