#!/bin/sh
# fv-backup.sh DIR: copies DIR encrypted with restic and thins out old snapshots.
# Used for the PocketBase backups of each service and for the Pocket ID data directory.
set -eu
dir=${1:?usage: fv-backup.sh DIR}
[ -d "$dir" ] || { echo "missing directory $dir" >&2; exit 1; }
restic snapshots --quiet >/dev/null 2>&1 || restic init
restic backup --quiet --tag fv "$dir"
restic forget --quiet --tag fv --keep-daily 14 --keep-weekly 8 --keep-monthly 12 --prune
restic check --quiet --read-data-subset 1%
