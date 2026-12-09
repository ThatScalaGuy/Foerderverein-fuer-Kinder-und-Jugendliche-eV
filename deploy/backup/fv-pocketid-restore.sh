#!/bin/sh
# fv-pocketid-restore.sh TARGET [SNAPSHOT]: restores the Pocket ID data directory into TARGET.
# The restic settings come from /etc/fv/pocketid.restic.env. Switch over by hand, see deploy/README.md.
set -eu
target=${1:?usage: fv-pocketid-restore.sh TARGET [SNAPSHOT]}
snap=${2:-latest}
src=/var/backups/pocket-id/data
command -v restic >/dev/null || { echo "restic is missing" >&2; exit 1; }

while IFS= read -r line || [ -n "$line" ]; do
	case $line in '' | '#'*) continue ;; esac
	val=${line#*=}
	case $val in \"*\" | \'*\') val=${val#?} val=${val%?} ;; esac
	export "${line%%=*}=$val"
done </etc/fv/pocketid.restic.env

[ ! -e "$target" ] || [ -z "$(ls -A "$target")" ] || { echo "$target is not empty" >&2; exit 1; }
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
restic restore "$snap" --tag fv --target "$tmp" --include "$src"
[ -d "$tmp$src" ] || { echo "no Pocket ID data in snapshot $snap" >&2; exit 1; }
mkdir -p "$target"
cp -a "$tmp$src/." "$target/"
echo "done. Check $target (database, keys/, uploads/), then stop pocket-id, swap the directory and start it."
