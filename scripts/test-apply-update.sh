#!/bin/sh
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
SWAP_SCRIPT="$SCRIPT_DIR/bloodhound-apply-update.sh"

TMP_ROOT=$(mktemp -d "${TMPDIR:-/tmp}/bh-swap-test.XXXXXX")
trap 'rm -rf "$TMP_ROOT"' EXIT

# 1. Test successful swap after dummy parent PID exits
TARGET_APP="$TMP_ROOT/Bloodhound.app"
STAGING_DIR="$TMP_ROOT/staging"
STAGED_APP="$STAGING_DIR/Bloodhound.app"
mkdir -p "$TARGET_APP/Contents/MacOS" "$STAGED_APP/Contents/MacOS"
printf 'old\n' > "$TARGET_APP/Contents/MacOS/version.txt"
printf 'new\n' > "$STAGED_APP/Contents/MacOS/version.txt"

sleep 0.4 &
DUMMY_PID=$!

BLOODHOUND_SKIP_RELAUNCH=1 sh "$SWAP_SCRIPT" "$DUMMY_PID" "$TARGET_APP" "$STAGED_APP" "$STAGING_DIR"

ACTUAL=$(cat "$TARGET_APP/Contents/MacOS/version.txt")
if [ "$ACTUAL" != "new" ]; then
  echo "FAIL: expected new version after swap, got '$ACTUAL'" >&2
  exit 1
fi
if [ -d "$STAGING_DIR" ]; then
  echo "FAIL: staging directory was not cleaned up" >&2
  exit 1
fi
if [ -e "${TARGET_APP}.old.${DUMMY_PID}" ]; then
  echo "FAIL: backup bundle was not cleaned up" >&2
  exit 1
fi

# 2. Test rollback when staged bundle cannot be moved into place (missing staged app)
TARGET_APP2="$TMP_ROOT/Rollback.app"
STAGING_DIR2="$TMP_ROOT/staging2"
STAGED_APP2="$STAGING_DIR2/Missing.app"
mkdir -p "$TARGET_APP2/Contents/MacOS" "$STAGING_DIR2"
printf 'keep-me\n' > "$TARGET_APP2/Contents/MacOS/version.txt"

if BLOODHOUND_SKIP_RELAUNCH=1 sh "$SWAP_SCRIPT" "999999" "$TARGET_APP2" "$STAGED_APP2" "$STAGING_DIR2" 2>/dev/null; then
  echo "FAIL: expected non-zero exit when staged app is missing" >&2
  exit 1
fi
ACTUAL2=$(cat "$TARGET_APP2/Contents/MacOS/version.txt")
if [ "$ACTUAL2" != "keep-me" ]; then
  echo "FAIL: target app was modified on failed swap" >&2
  exit 1
fi

# 2b. Test true mid-swap rollback: target moves to backup, then moving staged app fails (read-only staging dir)
TARGET_APP3="$TMP_ROOT/MidSwap.app"
STAGING_DIR3="$TMP_ROOT/staging3"
STAGED_APP3="$STAGING_DIR3/Bloodhound.app"
mkdir -p "$TARGET_APP3/Contents/MacOS" "$STAGED_APP3/Contents/MacOS"
printf 'original\n' > "$TARGET_APP3/Contents/MacOS/version.txt"
printf 'staged\n' > "$STAGED_APP3/Contents/MacOS/version.txt"
chmod 555 "$STAGING_DIR3"

if touch "$STAGING_DIR3/.ro-probe" 2>/dev/null; then
  rm -f "$STAGING_DIR3/.ro-probe"
  chmod 755 "$STAGING_DIR3"
  echo "SKIP: read-only staging rollback test (filesystem/UID ignores chmod 555)"
else
  if BLOODHOUND_SKIP_RELAUNCH=1 sh "$SWAP_SCRIPT" "999999" "$TARGET_APP3" "$STAGED_APP3" "$STAGING_DIR3" 2>/dev/null; then
    [ -d "$STAGING_DIR3" ] && chmod 755 "$STAGING_DIR3"
    echo "FAIL: expected non-zero exit when staged app move fails" >&2
    exit 1
  fi
  [ -d "$STAGING_DIR3" ] && chmod 755 "$STAGING_DIR3"
  ACTUAL3=$(cat "$TARGET_APP3/Contents/MacOS/version.txt")
  if [ "$ACTUAL3" != "original" ]; then
    echo "FAIL: backup was not restored on mid-swap failure, got '$ACTUAL3'" >&2
    exit 1
  fi
fi

# 3. Test invalid non-.app target rejected
if BLOODHOUND_SKIP_RELAUNCH=1 sh "$SWAP_SCRIPT" "999999" "$TMP_ROOT/not-an-app" "$STAGED_APP" "$STAGING_DIR" 2>/dev/null; then
  echo "FAIL: expected non-zero exit for non-.app path" >&2
  exit 1
fi

# 4. Test invalid PARENT_PID (0, 1, non-numeric) rejected immediately without waiting
TARGET_APP4="$TMP_ROOT/PidCheck.app"
STAGING_DIR4="$TMP_ROOT/staging4"
STAGED_APP4="$STAGING_DIR4/Bloodhound.app"
mkdir -p "$TARGET_APP4/Contents/MacOS" "$STAGED_APP4/Contents/MacOS"
for BAD_PID in 0 1 abc; do
  if BLOODHOUND_SKIP_RELAUNCH=1 sh "$SWAP_SCRIPT" "$BAD_PID" "$TARGET_APP4" "$STAGED_APP4" "$STAGING_DIR4" 2>/dev/null; then
    echo "FAIL: expected non-zero exit for invalid PARENT_PID '$BAD_PID'" >&2
    exit 1
  fi
done

echo "PASS: bloodhound-apply-update.sh tests"
