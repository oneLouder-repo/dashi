#!/bin/sh
# Releases on your own server (deploy/compose.yaml), run from anywhere in the repository:
#   deploy/release.sh              pull, back up the database, build, start, check /healthz
#   deploy/release.sh rollback     go back to the release before this one
#   deploy/release.sh rollback abc1234   go back to that commit's image
#   deploy/release.sh list         the images kept, newest first, and which one is running
# Each release is an image named after its commit (dashi:<short sha>); the last five are kept.
set -e
cd "$(dirname "$0")/.."
C="docker compose -f deploy/compose.yaml"
STATE=deploy/.env
current() { sed -n 's/^DASHI_TAG=//p' "$STATE" 2>/dev/null; }
previous() { sed -n 's/^PREVIOUS_TAG=//p' "$STATE" 2>/dev/null; }

healthy() {
  i=0
  while [ $i -lt 40 ]; do
    id=$($C ps -q dashi)
    status=$(docker inspect --format '{{.State.Health.Status}}' "$id" 2>/dev/null || echo starting)
    [ "$status" = healthy ] && return 0
    [ "$status" = unhealthy ] && return 1
    i=$((i + 1)); sleep 5
  done
  return 1
}

switch_to() {
  printf 'DASHI_TAG=%s\nPREVIOUS_TAG=%s\n' "$1" "$2" > "$STATE"
  $C up -d
  if healthy; then echo "Running dashi:$1."; else echo "dashi:$1 isn't healthy: see '$C logs dashi'. To go back: deploy/release.sh rollback" >&2; exit 1; fi
}

case "${1:-deploy}" in
  deploy)
    git pull --ff-only
    tag=$(git rev-parse --short HEAD)
    was=$(current)
    # A snapshot of the database first (kept in /data/backups), if a release is running.
    [ -n "$($C ps -q dashi 2>/dev/null)" ] && $C exec -T dashi npm run -s backup || true
    DASHI_TAG=$tag $C build dashi
    switch_to "$tag" "${was:-$tag}"
    # Keep the last five images.
    docker images dashi --format '{{.Tag}}' | grep -v latest | tail -n +6 | while read -r old; do
      [ "$old" != "$tag" ] && [ "$old" != "$was" ] && docker rmi "dashi:$old" >/dev/null 2>&1 || true
    done
    ;;
  rollback)
    to=${2:-$(previous)}
    [ -n "$to" ] || { echo "No earlier release to go back to." >&2; exit 1; }
    docker image inspect "dashi:$to" >/dev/null 2>&1 || { echo "No image dashi:$to here (deploy/release.sh list)." >&2; exit 1; }
    switch_to "$to" "$(current)"
    ;;
  list)
    echo "Running: dashi:$(current)"
    docker images dashi --format '{{.Tag}}  {{.CreatedSince}}'
    ;;
  *)
    sed -n '2,8p' "$0"; exit 1
    ;;
esac
