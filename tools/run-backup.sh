#!/bin/bash
set -u
umask 077
# launchd wrapper for tools/remote-backup.py, installed next to it in the
# private backup directory. Exit 2 means the snapshot was SAVED but cleanup was
# skipped (sharp comment drop, or an unreadable drop-guard.json); nothing was
# deleted. remote-backup.py prints one "NEEDS REVIEW:" summary line saying which
# case it is; that line is copied to backup.log and NEEDS-REVIEW.txt and the job
# ends as a success. Exit 3 means the snapshot was SAVED but pruning expired
# snapshots hit an error; that "CLEANUP WARNING:" line is written to both
# backup.log and backup-error.log and exit 3 is propagated. Other non-zero codes
# are failures for backup-error.log.
D="${INABAKUMORI_BACKUP_DIR:-$HOME/Library/Application Support/inabakumori-site-backup}"
PY="${INABAKUMORI_BACKUP_PYTHON:-/usr/bin/python3}"
out=$("$PY" -B "$D/remote-backup.py" "$D/backup-config.json")
rc=$?
printf '%s\n' "$out" | grep -vE '^(NEEDS REVIEW|CLEANUP WARNING): ' || true
stamp=$(date "+%Y-%m-%d %H:%M:%S %Z")
if [ "$rc" -eq 2 ]; then
  line=$(printf '%s\n' "$out" | grep -m1 '^NEEDS REVIEW: ')
  [ -n "$line" ] || line="NEEDS REVIEW: snapshot saved, cleanup skipped; nothing deleted. Details in backup-error.log."
  echo "$stamp $line" >> "$D/backup.log"
  echo "$stamp $line" >> "$D/NEEDS-REVIEW.txt"
  chmod 600 "$D/NEEDS-REVIEW.txt"
  exit 0
fi
if [ "$rc" -eq 3 ]; then
  line=$(printf '%s\n' "$out" | grep -m1 '^CLEANUP WARNING: ')
  [ -n "$line" ] || line="CLEANUP WARNING: snapshot saved, but expired snapshot cleanup failed. Details in backup-error.log."
  echo "$stamp $line" >> "$D/backup.log"
  echo "$stamp $line" >> "$D/backup-error.log"
  exit 3
fi
[ "$rc" -ne 0 ] && echo "$stamp FAILED: exit $rc" >> "$D/backup-error.log"
exit "$rc"
