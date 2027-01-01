#!/bin/sh
# Detached atomic updater for Bloodhound on Linux (portable directory or AppImage).
# Usage: bloodhound-apply-update-linux.sh --dir|--appimage <parent_pid> <target> <staged> <staging_dir>
set -eu

if [ "$#" -ne 5 ]; then
  echo "usage: $0 --dir|--appimage <parent_pid> <target> <staged> <staging_dir>" >&2
  exit 2
fi

MODE="$1"
PARENT_PID="$2"
TARGET="${3%/}"
STAGED="${4%/}"
STAGING_DIR="${5%/}"

if [ -z "$TARGET" ] || [ "$TARGET" = "/" ] || [ -z "$STAGED" ]; then
  echo "error: invalid target or staged path" >&2
  exit 2
fi

case "$MODE" in
  --dir|--appimage) ;;
  *) echo "error: mode must be --dir or --appimage" >&2; exit 2 ;;
esac

case "$PARENT_PID" in
  ''|*[!0-9]*) echo "error: parent_pid must be a positive integer" >&2; exit 2 ;;
esac
if [ "$PARENT_PID" -le 1 ]; then
  echo "error: parent_pid must be > 1" >&2
  exit 2
fi

if [ "$MODE" = "--dir" ]; then
  if [ ! -d "$STAGED" ] || [ ! -d "$TARGET" ]; then
    echo "error: target and staged must be existing directories" >&2
    exit 1
  fi
else
  if [ ! -f "$STAGED" ] || [ ! -f "$TARGET" ]; then
    echo "error: target and staged must be existing AppImage files" >&2
    exit 1
  fi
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

NEW_PATH="${TARGET}.new.${PARENT_PID}"
BACKUP_PATH="${TARGET}.old.${PARENT_PID}"
rm -rf "$NEW_PATH" "$BACKUP_PATH"

if ! mv "$STAGED" "$NEW_PATH"; then
  rm -rf "$NEW_PATH" || true
  echo "error: failed to stage update alongside target" >&2
  exit 1
fi

if [ "$MODE" = "--appimage" ]; then
  if ! chmod 755 "$NEW_PATH"; then
    rm -f "$NEW_PATH" || true
    echo "error: failed to mark AppImage executable" >&2
    exit 1
  fi
  # Single atomic rename(2) on same filesystem — zero missing-file window.
  if ! mv -f "$NEW_PATH" "$TARGET"; then
    rm -f "$NEW_PATH" || true
    echo "error: failed to atomically replace AppImage" >&2
    exit 1
  fi
else
  mv "$TARGET" "$BACKUP_PATH"
  if ! mv "$NEW_PATH" "$TARGET"; then
    mv "$BACKUP_PATH" "$TARGET" || true
    rm -rf "$NEW_PATH" || true
    echo "error: failed to move staged update into place; restored backup" >&2
    exit 1
  fi
  rm -rf "$BACKUP_PATH"
fi

rm -rf "$STAGING_DIR"

if [ "${BLOODHOUND_SKIP_RELAUNCH:-0}" != "1" ]; then
  if [ "$MODE" = "--appimage" ]; then
    nohup "$TARGET" >/dev/null 2>&1 &
  elif [ -x "$TARGET/bloodhound" ]; then
    nohup "$TARGET/bloodhound" >/dev/null 2>&1 &
  elif [ -x "$TARGET/firefox" ]; then
    nohup "$TARGET/firefox" >/dev/null 2>&1 &
  fi
fi

case "$0" in
  */bloodhound-apply-update-[0-9]*.sh) rm -f "$0" || true ;;
esac
