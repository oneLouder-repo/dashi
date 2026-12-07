#!/bin/sh
# Start Dashi in its container (see Dockerfile).
#  1. A host's disk is mounted over /data as root: hand it to the unprivileged `node` user.
#  2. With a bucket attached (BUCKET_NAME), Litestream first restores the
#     database if the disk is new and empty, then runs Dashi and copies every
#     change to the bucket while it runs.
#  3. Without one, Dashi runs on its own (daily snapshots still happen).
#  A database waiting at /data/restore-on-start.db (a snapshot copied there to undo
#  a mistake) replaces toolbox.db first; the one it replaces is kept beside it.
set -e
if [ -f /data/restore-on-start.db ]; then
  STAMP=$(date -u +%Y-%m-%dT%H-%M-%S)
  for f in toolbox.db toolbox.db-wal toolbox.db-shm; do
    [ -f "/data/$f" ] && mv "/data/$f" "/data/before-restore-$STAMP-$f"
  done
  mv /data/restore-on-start.db /data/toolbox.db
  echo "restore: started from restore-on-start.db; the old database is /data/before-restore-$STAMP-toolbox.db" >&2
fi
chown -R node:node /data
AS_NODE="setpriv --reuid=node --regid=node --init-groups"
APP="node --disable-warning=ExperimentalWarning server.js"

if [ -n "$BUCKET_NAME" ] && command -v litestream >/dev/null 2>&1; then
  # A failed restore (bucket unreachable) must not keep Dashi down: say so and carry on.
  $AS_NODE litestream restore -config /app/deploy/litestream.yml -if-db-not-exists -if-replica-exists /data/toolbox.db \
    || echo "litestream: restore failed, starting without it (see the error above)" >&2
  exec $AS_NODE litestream replicate -config /app/deploy/litestream.yml -exec "$APP"
fi
exec $AS_NODE $APP
