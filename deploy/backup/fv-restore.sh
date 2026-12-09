#!/bin/sh
# fv-restore.sh SERVICE TARGET [SNAPSHOT]: restores the newest PocketBase backup of SERVICE into TARGET.
# Run it on a test instance first. The restic settings come from /etc/fv/SERVICE.restic.env.
# Afterwards: deletions are applied again and all sessions end. Check the data before you go live.
set -eu
svc=${1:?usage: fv-restore.sh SERVICE TARGET [SNAPSHOT]}
target=${2:?usage: fv-restore.sh SERVICE TARGET [SNAPSHOT]}
snap=${3:-latest}
bin=/opt/fv/bin/fv-$svc

set -a
# shellcheck disable=SC1090
. "/etc/fv/$svc.restic.env"
# shellcheck disable=SC1090
. "/etc/fv/$svc.env"
set +a

[ ! -e "$target/data.db" ] || { echo "$target already holds data, choose an empty directory" >&2; exit 1; }
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

restic restore "$snap" --tag fv --target "$tmp"
zip=$(find "$tmp" -name '*.zip' -type f | sort | tail -n 1)
[ -n "$zip" ] || { echo "no backup archive in snapshot $snap" >&2; exit 1; }
echo "restoring $(basename "$zip")"
mkdir -p "$target"
unzip -q "$zip" -d "$target"

"$bin" reapply-deletions --dir "$target"
"$bin" end-sessions --dir "$target"
if id "fv-$svc" >/dev/null 2>&1; then chown -R "fv-$svc:fv-$svc" "$target"; fi
echo "done. Start a test instance on $target, check occupancy and samples, then switch over."
