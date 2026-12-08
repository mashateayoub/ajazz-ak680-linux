#!/usr/bin/env bash
# Install the AJAZZ (Rongyuan) keyboard driver on Linux.
#
# Builds a Linux app from YOUR copy of the official Windows installer:
#   * the vendor's Electron UI (unmodified) runs on Linux Electron 22.3.15
#   * the Windows-only iot_driver.exe is replaced by driver/ajazz_iot_driver.py
#
# usage: ./install.sh [path/to/AJAZZ_...exe | path/to/AJAZZ_...zip]
set -euo pipefail

ELECTRON_VERSION="22.3.15"
APP_NAME="ajazz-driver"
PREFIX="${XDG_DATA_HOME:-$HOME/.local/share}/$APP_NAME"
BIN_DIR="$HOME/.local/bin"
SYSTEMD_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
APPS_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

say() { printf '\033[1;34m==>\033[0m %s\n' "$*"; }
die() { printf '\033[1;31merror:\033[0m %s\n' "$*" >&2; exit 1; }

for cmd in python3 7z curl unzip sha256sum; do
    command -v "$cmd" >/dev/null || die "missing '$cmd' (sudo apt install python3 p7zip-full curl unzip coreutils)"
done

# ---------------------------------------------------------------- locate vendor installer
SRC="${1:-}"
if [[ -z "$SRC" ]]; then
    SRC="$(find "$HOME/Downloads" -maxdepth 3 -type f \( -iname 'AJAZZ*AK680*.exe' -o -iname 'AJAZZ*AK680*.zip' \) 2>/dev/null | sort | tail -1 || true)"
fi
[[ -n "$SRC" && -f "$SRC" ]] || die "pass the path of the official AJAZZ driver installer (.exe or .zip)"
say "vendor installer: $SRC"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

if [[ "$SRC" == *.zip ]]; then
    unzip -q "$SRC" -d "$WORK/zip"
    SRC="$(find "$WORK/zip" -type f -iname '*.exe' | head -1)"
    [[ -n "$SRC" ]] || die "no .exe inside the zip"
fi

say "unpacking NSIS installer"
7z x -y -o"$WORK/nsis" "$SRC" >/dev/null
PAYLOAD="$(find "$WORK/nsis" -name 'app-32.7z' -o -name 'app-64.7z' | head -1)"
[[ -n "$PAYLOAD" ]] || die "not an electron-builder installer (no app-*.7z payload)"
7z x -y -o"$WORK/app" "$PAYLOAD" >/dev/null
VAPP="$WORK/app/resources/app"
[[ -f "$VAPP/package.json" && -f "$VAPP/iot_driver.exe" ]] || die "unexpected installer layout"
VERSION="$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))["version"])' "$VAPP/package.json")"
say "vendor app version $VERSION"

# ---------------------------------------------------------------- electron runtime
EZIP="electron-v${ELECTRON_VERSION}-linux-x64.zip"
EURL="https://github.com/electron/electron/releases/download/v${ELECTRON_VERSION}"
CACHE="${XDG_CACHE_HOME:-$HOME/.cache}/$APP_NAME"
mkdir -p "$CACHE"
if [[ ! -f "$CACHE/$EZIP" ]]; then
    say "downloading Electron $ELECTRON_VERSION"
    curl -fL --progress-bar -o "$CACHE/$EZIP.part" "$EURL/$EZIP"
    mv "$CACHE/$EZIP.part" "$CACHE/$EZIP"
fi
curl -fsSL -o "$WORK/SHASUMS256.txt" "$EURL/SHASUMS256.txt"
( cd "$CACHE" && grep " \*\?$EZIP\$" "$WORK/SHASUMS256.txt" | sed 's/ \*/  /' | sha256sum -c --quiet ) \
    || die "Electron checksum mismatch; delete $CACHE/$EZIP and retry"

# ---------------------------------------------------------------- assemble
say "installing to $PREFIX"
systemctl --user stop ajazz-iot-driver.service 2>/dev/null || true
rm -rf "$PREFIX.new"
mkdir -p "$PREFIX.new/electron" "$PREFIX.new/driver"
unzip -q "$CACHE/$EZIP" -d "$PREFIX.new/electron"
mv "$PREFIX.new/electron/electron" "$PREFIX.new/electron/$APP_NAME"
rm -f "$PREFIX.new/electron/resources/default_app.asar"
cp -a "$VAPP" "$PREFIX.new/electron/resources/app"
chmod -R u+w "$PREFIX.new/electron/resources/app"   # the UI rewrites its own bundle on update
python3 -I "$HERE/tools/extract_device_table.py" "$VAPP/iot_driver.exe" "$PREFIX.new/driver/devices.toml"
# The UI only copies this file around on Linux (it never runs it); keep a stub.
rm -f "$PREFIX.new/electron/resources/app/iot_driver.exe"
printf 'Windows driver replaced by ajazz_iot_driver.py on Linux\n' > "$PREFIX.new/electron/resources/app/iot_driver.exe"
install -m 755 "$HERE/driver/ajazz_iot_driver.py" "$PREFIX.new/driver/ajazz_iot_driver.py"
cp "$VAPP/company/"*/APP.png "$PREFIX.new/icon.png" 2>/dev/null || true
rm -rf "$PREFIX"
mv "$PREFIX.new" "$PREFIX"

# ---------------------------------------------------------------- driver service
mkdir -p "$SYSTEMD_DIR"
cat > "$SYSTEMD_DIR/ajazz-iot-driver.service" <<EOF
[Unit]
Description=AJAZZ keyboard driver helper (gRPC-web on 127.0.0.1:3814)

[Service]
ExecStart=/usr/bin/env python3 -I $PREFIX/driver/ajazz_iot_driver.py -v
Restart=on-failure
RestartSec=2

[Install]
WantedBy=default.target
EOF
systemctl --user daemon-reload

# ---------------------------------------------------------------- launcher
mkdir -p "$BIN_DIR" "$APPS_DIR"
cat > "$BIN_DIR/$APP_NAME" <<EOF
#!/bin/sh
# make sure the driver helper is up (the UI expects it on 127.0.0.1:3814)
systemctl --user start ajazz-iot-driver.service 2>/dev/null || true
exec "$PREFIX/electron/$APP_NAME" --no-sandbox "\$@"
EOF
chmod 755 "$BIN_DIR/$APP_NAME"
cat > "$APPS_DIR/$APP_NAME.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=AJAZZ Driver
Comment=Configure AJAZZ AK680 MAX and other Rongyuan keyboards
Exec=$BIN_DIR/$APP_NAME
Icon=$PREFIX/icon.png
Terminal=false
Categories=Settings;HardwareSettings;
StartupWMClass=AJAZZ Driver
EOF

# ---------------------------------------------------------------- permissions
if ! grep -rqsi '3151' /etc/udev/rules.d /usr/lib/udev/rules.d /lib/udev/rules.d 2>/dev/null; then
    say "installing udev rule for VID 0x3151 (needs sudo)"
    sudo install -m 644 "$HERE/udev/70-ajazz-rongyuan.rules" /etc/udev/rules.d/
    sudo udevadm control --reload-rules
    sudo udevadm trigger --subsystem-match=hidraw
else
    say "udev access rule for VID 0x3151 already present"
fi

# ---------------------------------------------------------------- check + start
say "devices found (service still stopped, so nothing else is talking to them):"
"$PREFIX/driver/ajazz_iot_driver.py" --devices "$PREFIX/driver/devices.toml" --list || true
systemctl --user enable --now ajazz-iot-driver.service
say "done. Start 'AJAZZ Driver' from your app menu or run: $APP_NAME"
