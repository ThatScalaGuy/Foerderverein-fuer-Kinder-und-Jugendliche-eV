#!/bin/sh
# fv-pocketid-backup.sh: copies the Pocket ID data directory while the service is stopped,
# starts it again at once and only then uploads the copy. Sign-in is down for the local copy only.
set -eu
src=${POCKETID_DATA:-/var/lib/pocket-id/data}
stage=/var/backups/pocket-id/data
install -d -m 0700 /var/backups/pocket-id
systemctl stop pocket-id
trap 'systemctl start pocket-id' EXIT
rm -rf "$stage"
cp -a "$src" "$stage"
systemctl start pocket-id
trap - EXIT
/opt/fv/bin/fv-backup.sh "$stage"
