#!/usr/bin/env bash
# Compilation de l'AppImage Linux (x86_64). À lancer sur une distribution ancienne (ex. Ubuntu 22.04)
# pour une compatibilité maximale (glibc).
set -euo pipefail
cd "$(dirname "$0")/.."
python3 -m venv .venv && source .venv/bin/activate
pip install --upgrade pip && pip install -r requirements.txt
pyinstaller build/izyos_diagnostic.spec --noconfirm --clean --distpath dist/linux --workpath build/_work

APPDIR=build/_work/AppDir
rm -rf "$APPDIR" && mkdir -p "$APPDIR/usr/bin"
cp dist/linux/IZYOS_Diagnostic "$APPDIR/usr/bin/izyos-diagnostic"
cp izyos_diag/assets/icon.png "$APPDIR/izyos-diagnostic.png"
cat > "$APPDIR/izyos-diagnostic.desktop" <<DESK
[Desktop Entry]
Type=Application
Name=IZYOS Diagnostic
Comment=Diagnostic et benchmark des PC avant reconditionnement
Exec=izyos-diagnostic
Icon=izyos-diagnostic
Categories=Utility;System;
Terminal=false
DESK
cat > "$APPDIR/AppRun" <<'RUN'
#!/bin/sh
HERE="$(dirname "$(readlink -f "$0")")"
exec "$HERE/usr/bin/izyos-diagnostic" "$@"
RUN
chmod +x "$APPDIR/AppRun"
if [ ! -x build/appimagetool ]; then
  curl -fsSL -o build/appimagetool \
    https://github.com/AppImage/appimagetool/releases/download/continuous/appimagetool-x86_64.AppImage
  chmod +x build/appimagetool
fi
ARCH=x86_64 APPIMAGE_EXTRACT_AND_RUN=1 build/appimagetool "$APPDIR" dist/linux/IZYOS-Diagnostic-x86_64.AppImage
rm -f dist/linux/IZYOS_Diagnostic
echo "AppImage : dist/linux/IZYOS-Diagnostic-x86_64.AppImage"
