#!/bin/sh
# Daily backup for the pilot VPS: one snapshot per run under _backups/daily-YYYYMMDD-HHMM, then
# keep only the newest BACKUP_KEEP (default 7). Meant for cron; see docs/DEPLOY_PILOT.md.
# Env: PILOT_COMPOSE_FILE (as backup-pilot.sh), BACKUP_KEEP, BACKUP_MIN_FREE_MB (default 2048),
#      BACKUP_OFFSITE_CMD (optional, run after a good snapshot with the snapshot path as $1),
#      BACKUP_CMD (default "sh scripts/backup-pilot.sh"; tests replace it).
set -eu
umask 077
keep=${BACKUP_KEEP:-7}
min_free_mb=${BACKUP_MIN_FREE_MB:-2048}
backup_cmd=${BACKUP_CMD:-sh scripts/backup-pilot.sh}
case "$keep" in ''|*[!0-9]*|0) echo "BACKUP_KEEP must be a positive number." >&2; exit 2;; esac
case "$min_free_mb" in ''|*[!0-9]*) echo "BACKUP_MIN_FREE_MB must be a number." >&2; exit 2;; esac
log() { printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*"; }
mkdir -p _backups
lock=_backups/.daily.lock
if ! mkdir "$lock" 2>/dev/null; then
  old=$(cat "$lock/pid" 2>/dev/null || true)
  if [ -n "$old" ] && kill -0 "$old" 2>/dev/null; then log "Another backup is running (pid $old); skipping."; exit 3; fi
  log "Removing a stale lock (pid ${old:-unknown})."
  rm -rf "$lock"; mkdir "$lock"
fi
echo $$ > "$lock/pid"
dir=
ok=0
cleanup() {
  [ "$ok" = 1 ] || { [ -z "$dir" ] || rm -rf "$dir"; }
  rm -rf "$lock"
}
trap cleanup EXIT HUP INT TERM
free_mb=$(df -Pk _backups | awk 'NR==2 {print int($4/1024)}')
if [ "$free_mb" -lt "$min_free_mb" ]; then
  log "Not enough free disk: ${free_mb} MB available, ${min_free_mb} MB required. No backup made, no old backup removed."
  exit 4
fi
dir=_backups/daily-$(date '+%Y%m%d-%H%M')
log "Backup start: $dir"
# shellcheck disable=SC2086
$backup_cmd "$dir"
test -s "$dir/db.sql" || { log "Backup finished but $dir/db.sql is missing or empty."; exit 5; }
ok=1
log "Backup done: $dir ($(du -sk "$dir" | awk '{print int($1/1024)}') MB)"
# Retention: only the exact daily-YYYYMMDD-HHMM names, newest first, only after a good snapshot.
n=0
for d in $(ls -1d _backups/daily-[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]-[0-9][0-9][0-9][0-9] 2>/dev/null | sort -r); do
  n=$((n + 1))
  if [ "$n" -gt "$keep" ]; then log "Removing old backup $d"; rm -rf "$d"; fi
done
if [ -n "${BACKUP_OFFSITE_CMD:-}" ]; then
  log "Offsite copy: $BACKUP_OFFSITE_CMD"
  # shellcheck disable=SC2086
  if ! $BACKUP_OFFSITE_CMD "$dir"; then log "Offsite copy FAILED (the local snapshot is kept)."; exit 6; fi
  log "Offsite copy done."
fi
