#!/bin/sh
# Package staged Linux Bloodhound directory into an AppImage.
# Usage: package-linux-appimage.sh <version> <arch: x86_64|arm64> <staged_dir> <out_dir>
set -eu

if [ "$#" -ne 4 ]; then
  echo "usage: $0 <version> <arch> <staged_dir> <out_dir>" >&2
  exit 2
fi

VERSION="$1"
ARCH="$2"
STAGED_DIR="$3"
OUT_DIR="$4"

if ! command -v appimagetool >/dev/null 2>&1; then
  echo "warning: appimagetool not found; skipping .AppImage generation" >&2
  exit 0
fi

APPIMAGE_ARCH="$ARCH"
if [ "$ARCH" = "arm64" ]; then
  APPIMAGE_ARCH="aarch64"
fi

APPDIR="$OUT_DIR/Bloodhound.AppDir"
rm -rf "$APPDIR"
mkdir -p "$APPDIR/usr/lib/bloodhound" "$APPDIR/usr/bin"
cp -R "$STAGED_DIR/." "$APPDIR/usr/lib/bloodhound/"

cat > "$APPDIR/AppRun" <<'EOF'
#!/bin/sh
HERE="$(dirname "$(readlink -f "$0")")"
if [ -x "$HERE/usr/lib/bloodhound/bloodhound" ]; then
  exec "$HERE/usr/lib/bloodhound/bloodhound" "$@"
fi
exec "$HERE/usr/lib/bloodhound/firefox" "$@"
EOF
chmod 755 "$APPDIR/AppRun"

cat > "$APPDIR/bloodhound.desktop" <<'EOF'
[Desktop Entry]
Name=Bloodhound
Comment=Lean Firefox-based browser powered by Blood
Exec=bloodhound %u
Icon=bloodhound
Type=Application
Categories=Network;WebBrowser;
MimeType=text/html;text/xml;application/xhtml+xml;x-scheme-handler/http;x-scheme-handler/https;
StartupWMClass=bloodhound
EOF

if [ -f "assets/brand/bloodhound-app-icon.svg" ]; then
  cp "assets/brand/bloodhound-app-icon.svg" "$APPDIR/bloodhound.svg"
  cp "assets/brand/bloodhound-app-icon.svg" "$APPDIR/.DirIcon"
fi

OUT_FILE="$OUT_DIR/Bloodhound-${VERSION}-linux-${ARCH}.AppImage"
ARCH="$APPIMAGE_ARCH" APPIMAGE_EXTRACT_AND_RUN=1 appimagetool --no-appstream "$APPDIR" "$OUT_FILE"
chmod 755 "$OUT_FILE"
rm -rf "$APPDIR"
