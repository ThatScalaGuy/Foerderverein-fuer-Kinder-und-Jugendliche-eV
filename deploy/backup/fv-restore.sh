#!/bin/sh
# fv-restore.sh SERVICE TARGET [SNAPSHOT]: restores the newest PocketBase backup of SERVICE into TARGET.
# Run it on a test instance first. The restic settings come from /etc/fv/SERVICE.restic.env.
# Afterwards: manual deletions are applied again, the deletion run runs and all sessions end. Check the data before you go live.
set -eu
svc=${1:?usage: fv-restore.sh SERVICE TARGET [SNAPSHOT]}
target=${2:?usage: fv-restore.sh SERVICE TARGET [SNAPSHOT]}
snap=${3:-latest}
bin=/opt/fv/bin/fv-$svc

for tool in restic unzip; do
	command -v "$tool" >/dev/null || { echo "$tool is missing" >&2; exit 1; }
done

# Read KEY=VALUE lines like systemd does. Sourcing would run values with spaces as commands.
load() {
	while IFS= read -r line || [ -n "$line" ]; do
		case $line in '' | '#'*) continue ;; esac
		val=${line#*=}
		case $val in \"*\" | \'*\') val=${val#?} val=${val%?} ;; esac
		export "${line%%=*}=$val"
	done <"$1"
}
load "/etc/fv/$svc.restic.env"
load "/etc/fv/$svc.env"

[ ! -e "$target/data.db" ] || { echo "$target already holds data, choose an empty directory" >&2; exit 1; }
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

restic restore "$snap" --tag fv --target "$tmp"
# Newest by time, not by name: automatic backups start with "@auto_", manual ones with "pb_".
dir=$(find "$tmp" -type d -name backups | head -n 1)
[ -n "$dir" ] || { echo "no backups folder in snapshot $snap" >&2; exit 1; }
# shellcheck disable=SC2012
zip=$(ls -1t "$dir"/*.zip 2>/dev/null | head -n 1)
[ -n "$zip" ] || { echo "no backup archive in snapshot $snap" >&2; exit 1; }
echo "restoring $(basename "$zip")"
mkdir -p "$target"
unzip -q "$zip" -d "$target"

# The deletion run first: it purges old trash, which can free folders that were deleted by hand.
"$bin" run-retention --dir "$target"
"$bin" reapply-deletions --dir "$target"
"$bin" end-sessions --dir "$target"
if id "fv-$svc" >/dev/null 2>&1; then chown -R "fv-$svc:fv-$svc" "$target"; fi
echo "done. Start a test instance on $target, check occupancy and samples, then switch over."
