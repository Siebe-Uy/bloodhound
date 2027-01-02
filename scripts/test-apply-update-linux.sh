#!/bin/sh
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
SWAP_SCRIPT="$SCRIPT_DIR/bloodhound-apply-update-linux.sh"

TMP_ROOT=$(mktemp -d "${TMPDIR:-/tmp}/bh-linux-swap-test.XXXXXX")
trap 'rm -rf "$TMP_ROOT"' EXIT

# 1. Directory swap after dummy PID exits
TARGET_DIR="$TMP_ROOT/bloodhound"
STAGING_DIR="$TMP_ROOT/staging-dir"
STAGED_DIR="$STAGING_DIR/bloodhound"
mkdir -p "$TARGET_DIR" "$STAGED_DIR"
printf 'old\n' > "$TARGET_DIR/version.txt"
printf 'new\n' > "$STAGED_DIR/version.txt"
touch "$STAGED_DIR/bloodhound"

sleep 0.3 &
DUMMY_PID=$!
BLOODHOUND_SKIP_RELAUNCH=1 sh "$SWAP_SCRIPT" --dir "$DUMMY_PID" "${TARGET_DIR}/" "$STAGED_DIR" "$STAGING_DIR"

if [ "$(cat "$TARGET_DIR/version.txt")" != "new" ]; then
  echo "FAIL: expected new version after --dir swap" >&2
  exit 1
fi
if [ -d "$STAGING_DIR" ]; then
  echo "FAIL: staging dir not cleaned up after --dir swap" >&2
  exit 1
fi

# 2. AppImage in-place atomic swap
TARGET_AI="$TMP_ROOT/Bloodhound.AppImage"
STAGING_AI_DIR="$TMP_ROOT/staging-ai"
STAGED_AI="$STAGING_AI_DIR/Bloodhound-0.2.0-linux-x86_64.AppImage"
mkdir -p "$STAGING_AI_DIR"
printf 'old-appimage\n' > "$TARGET_AI"
printf 'new-appimage\n' > "$STAGED_AI"
chmod 755 "$TARGET_AI" "$STAGED_AI"

sleep 0.2 &
AI_PID=$!
BLOODHOUND_SKIP_RELAUNCH=1 sh "$SWAP_SCRIPT" --appimage "$AI_PID" "$TARGET_AI" "$STAGED_AI" "$STAGING_AI_DIR"

if [ "$(cat "$TARGET_AI")" != "new-appimage" ]; then
  echo "FAIL: expected new AppImage after --appimage swap" >&2
  exit 1
fi
touch "$TMP_ROOT/.exec-probe"
chmod 755 "$TMP_ROOT/.exec-probe"
if [ -x "$TMP_ROOT/.exec-probe" ]; then
  if [ ! -x "$TARGET_AI" ]; then
    echo "FAIL: swapped AppImage is not executable" >&2
    exit 1
  fi
fi
rm -f "$TMP_ROOT/.exec-probe"

# 3. Invalid PIDs rejected immediately
for BAD_PID in 0 1 abc; do
  if BLOODHOUND_SKIP_RELAUNCH=1 sh "$SWAP_SCRIPT" --dir "$BAD_PID" "$TARGET_DIR" "$TARGET_DIR" "$TMP_ROOT" 2>/dev/null; then
    echo "FAIL: expected non-zero exit for invalid PID '$BAD_PID'" >&2
    exit 1
  fi
done

# 4. Rollback / untouched target when staged dir fails to move
TARGET_DIR2="$TMP_ROOT/bloodhound-rb"
STAGING_DIR2="$TMP_ROOT/staging-rb"
STAGED_DIR2="$STAGING_DIR2/bloodhound"
mkdir -p "$TARGET_DIR2" "$STAGED_DIR2"
printf 'keep\n' > "$TARGET_DIR2/version.txt"
printf 'staged\n' > "$STAGED_DIR2/version.txt"
touch "$STAGED_DIR2/bloodhound"
chmod 555 "$STAGING_DIR2"

if touch "$STAGING_DIR2/.ro-probe" 2>/dev/null; then
  rm -f "$STAGING_DIR2/.ro-probe"
  chmod 755 "$STAGING_DIR2"
  echo "SKIP: read-only staging rollback test (filesystem/UID ignores chmod 555)"
else
  if BLOODHOUND_SKIP_RELAUNCH=1 sh "$SWAP_SCRIPT" --dir "999999" "$TARGET_DIR2" "$STAGED_DIR2" "$STAGING_DIR2" 2>/dev/null; then
    [ -d "$STAGING_DIR2" ] && chmod 755 "$STAGING_DIR2"
    echo "FAIL: expected non-zero exit on read-only staging dir" >&2
    exit 1
  fi
  [ -d "$STAGING_DIR2" ] && chmod 755 "$STAGING_DIR2"
  if [ "$(cat "$TARGET_DIR2/version.txt")" != "keep" ]; then
    echo "FAIL: target dir not preserved on swap failure" >&2
    exit 1
  fi
fi

echo "PASS: bloodhound-apply-update-linux.sh tests"
