#!/bin/sh
# Package staged Linux Bloodhound directory into a Debian .deb package.
# Usage: package-linux-deb.sh <version> <arch: x86_64|arm64> <staged_dir> <out_dir>
set -eu

if [ "$#" -ne 4 ]; then
  echo "usage: $0 <version> <arch> <staged_dir> <out_dir>" >&2
  exit 2
fi

VERSION="$1"
ARCH="$2"
STAGED_DIR="$3"
OUT_DIR="$4"

if ! command -v dpkg-deb >/dev/null 2>&1; then
  echo "warning: dpkg-deb not found; skipping .deb generation" >&2
  exit 0
fi

DEB_ARCH="amd64"
if [ "$ARCH" = "arm64" ]; then
  DEB_ARCH="arm64"
fi

PKG_ROOT="$OUT_DIR/deb-root"
rm -rf "$PKG_ROOT"
mkdir -p "$PKG_ROOT/DEBIAN" "$PKG_ROOT/usr/lib/bloodhound" "$PKG_ROOT/usr/bin" \
  "$PKG_ROOT/usr/share/applications" "$PKG_ROOT/usr/share/icons/hicolor/scalable/apps"

cp -R "$STAGED_DIR/." "$PKG_ROOT/usr/lib/bloodhound/"

cat > "$PKG_ROOT/usr/bin/bloodhound" <<'EOF'
#!/bin/sh
if [ -x "/usr/lib/bloodhound/bloodhound" ]; then
  exec /usr/lib/bloodhound/bloodhound "$@"
fi
exec /usr/lib/bloodhound/firefox "$@"
EOF
chmod 755 "$PKG_ROOT/usr/bin/bloodhound"

cat > "$PKG_ROOT/usr/share/applications/bloodhound.desktop" <<'EOF'
[Desktop Entry]
Name=Bloodhound
Comment=Lean Firefox-based browser powered by Blood
Exec=/usr/bin/bloodhound %u
Icon=bloodhound
Type=Application
Categories=Network;WebBrowser;
MimeType=text/html;text/xml;application/xhtml+xml;x-scheme-handler/http;x-scheme-handler/https;
StartupWMClass=bloodhound
EOF

if [ -f "assets/brand/bloodhound-app-icon.svg" ]; then
  cp "assets/brand/bloodhound-app-icon.svg" "$PKG_ROOT/usr/share/icons/hicolor/scalable/apps/bloodhound.svg"
fi

cat > "$PKG_ROOT/DEBIAN/control" <<EOF
Package: bloodhound
Version: ${VERSION}
Section: web
Priority: optional
Architecture: ${DEB_ARCH}
Maintainer: Bloodhound Contributors <https://github.com/Siebe-Uy/bloodhound>
Description: Lean Firefox-based desktop browser powered by Blood
EOF

OUT_FILE="$OUT_DIR/Bloodhound-${VERSION}-linux-${ARCH}.deb"
dpkg-deb --build --root-owner-group "$PKG_ROOT" "$OUT_FILE"
rm -rf "$PKG_ROOT"
