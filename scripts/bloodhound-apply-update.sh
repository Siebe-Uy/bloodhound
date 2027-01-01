#!/bin/sh
# Detached atomic app-bundle swapper for Bloodhound macOS self-updates.
# Usage: bloodhound-apply-update.sh <parent_pid> <target_app> <staged_app> <staging_dir>
set -eu

if [ "$#" -ne 4 ]; then
  echo "usage: $0 <parent_pid> <target_app> <staged_app> <staging_dir>" >&2
  exit 2
fi

PARENT_PID="$1"
TARGET_APP="$2"
STAGED_APP="$3"
STAGING_DIR="$4"

case "$PARENT_PID" in
  ''|*[!0-9]*) echo "error: parent_pid must be a positive integer" >&2; exit 2 ;;
esac
if [ "$PARENT_PID" -le 1 ]; then
  echo "error: parent_pid must be > 1" >&2
  exit 2
fi

case "$TARGET_APP" in
  *.app) ;;
  *) echo "error: target_app must end in .app" >&2; exit 2 ;;
esac

case "$STAGED_APP" in
  *.app) ;;
  *) echo "error: staged_app must end in .app" >&2; exit 2 ;;
esac

if [ ! -d "$STAGED_APP/Contents/MacOS" ]; then
  echo "error: staged app bundle missing Contents/MacOS: $STAGED_APP" >&2
  exit 1
fi

if [ ! -d "$TARGET_APP" ]; then
  echo "error: target app bundle not found: $TARGET_APP" >&2
  exit 1
fi

# Wait up to 30 seconds for parent Bloodhound process to exit cleanly.
WAIT_TICKS=0
while kill -0 "$PARENT_PID" 2>/dev/null; do
  if [ "$WAIT_TICKS" -ge 150 ]; then
    echo "error: timed out waiting for PID $PARENT_PID to exit" >&2
    exit 1
  fi
  sleep 0.2
  WAIT_TICKS=$((WAIT_TICKS + 1))
done

# Stage onto the same filesystem as TARGET_APP before touching TARGET_APP,
# so cross-volume copies cannot break the atomic rename/rollback below.
NEW_APP="${TARGET_APP}.new.${PARENT_PID}"
BACKUP_APP="${TARGET_APP}.old.${PARENT_PID}"
rm -rf "$NEW_APP" "$BACKUP_APP"

if ! mv "$STAGED_APP" "$NEW_APP"; then
  rm -rf "$NEW_APP" || true
  echo "error: failed to stage bundle alongside target app" >&2
  exit 1
fi

if [ ! -d "$NEW_APP/Contents/MacOS" ]; then
  rm -rf "$NEW_APP" || true
  echo "error: staged bundle invalid after move" >&2
  exit 1
fi

mv "$TARGET_APP" "$BACKUP_APP"
if ! mv "$NEW_APP" "$TARGET_APP"; then
  mv "$BACKUP_APP" "$TARGET_APP" || true
  rm -rf "$NEW_APP" || true
  echo "error: failed to move staged app into place; restored backup" >&2
  exit 1
fi

rm -rf "$BACKUP_APP" "$STAGING_DIR"

if [ "${BLOODHOUND_SKIP_RELAUNCH:-0}" != "1" ]; then
  open -a "$TARGET_APP" || true
fi

# Remove temporary copy if running from /tmp
case "$0" in
  /tmp/bloodhound-apply-update-*) rm -f "$0" || true ;;
esac
