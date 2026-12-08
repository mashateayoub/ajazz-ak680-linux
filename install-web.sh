#!/usr/bin/env bash
# Build and install ajazz-config, the web configurator (WebHID), per user.
#
# usage: ./install-web.sh [path/to/AJAZZ-installer.exe|.zip]
#
# The keyboard layout is generated from the official AJAZZ driver UI. It is
# taken from the app installed by ./install.sh if present, otherwise from the
# installer you pass (same as ./install.sh accepts).
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_NAME="ajazz-config"
DATA="${XDG_DATA_HOME:-$HOME/.local/share}"
CONF="${XDG_CONFIG_HOME:-$HOME/.config}"
PREFIX="$DATA/$APP_NAME"
PORT=4791
DEVICE_JSON="$HERE/web/src/lib/ajazz/devices/ak680max.json"

say() { printf '\033[1;34m==>\033[0m %s\n' "$*"; }
die() { printf '\033[1;31merror:\033[0m %s\n' "$*" >&2; exit 1; }

for c in python3 node npm; do command -v "$c" >/dev/null || die "missing $c"; done

# 1. vendor UI bundle -> device description
bundle=""
for f in "$DATA"/ajazz-driver/electron/resources/app/dist/static/js/main_*.js; do
    [[ -f "$f" ]] && bundle="$f"
done
WORK=""
cleanup() { [[ -n "$WORK" ]] && rm -rf "$WORK"; }
trap cleanup EXIT
if [[ -z "$bundle" ]]; then
    src="${1:-}"
    [[ -n "$src" ]] || die "AJAZZ driver not installed; pass the AJAZZ installer (.exe or .zip)"
    for c in 7z unzip; do command -v "$c" >/dev/null || die "missing $c (sudo apt install p7zip-full unzip)"; done
    WORK="$(mktemp -d)"
    if [[ "$src" == *.zip ]]; then
        unzip -q "$src" -d "$WORK/zip"
        src="$(find "$WORK/zip" -iname '*.exe' | head -n1)"
    fi
    7z x -y -o"$WORK/nsis" "$src" >/dev/null
    7z x -y -o"$WORK/app" "$(find "$WORK/nsis" -name 'app-*.7z' | head -n1)" >/dev/null
    bundle="$(find "$WORK/app" -path '*dist/static/js/main_*.js' | head -n1)"
fi
[[ -f "$bundle" ]] || die "could not find the AJAZZ UI bundle"
say "generating keyboard layout from $(basename "$bundle")"
mkdir -p "$(dirname "$DEVICE_JSON")"
python3 -I "$HERE/tools/extract_layout.py" "$bundle" "$DEVICE_JSON"

# 2. build
say "building the web app (npm ci && npm run build)"
(cd "$HERE/web" && npm ci --no-audit --no-fund && npm test && npm run build)

# 3. install
say "installing to $PREFIX"
rm -rf "$PREFIX.new"
mkdir -p "$PREFIX.new"
cp -a "$HERE/web/build" "$PREFIX.new/build"
install -m 755 "$HERE/web/serve.py" "$PREFIX.new/serve.py"
rm -rf "$PREFIX"
mv "$PREFIX.new" "$PREFIX"

mkdir -p "$CONF/systemd/user"
cat > "$CONF/systemd/user/$APP_NAME.service" <<EOF
[Unit]
Description=ajazz-config web app (localhost only)

[Service]
ExecStart=/usr/bin/env python3 -I $PREFIX/serve.py --port $PORT $PREFIX/build
Restart=on-failure

[Install]
WantedBy=default.target
EOF
systemctl --user daemon-reload

mkdir -p "$HOME/.local/bin"
cat > "$HOME/.local/bin/$APP_NAME" <<EOF
#!/bin/sh
# Start the local server and open ajazz-config in a Chromium-based browser.
systemctl --user start $APP_NAME.service
url="http://127.0.0.1:$PORT/"
for b in google-chrome chromium chromium-browser brave-browser microsoft-edge; do
    if command -v "\$b" >/dev/null 2>&1; then exec "\$b" --app="\$url" "\$@"; fi
done
echo "No Chromium-based browser found (WebHID is needed). Open \$url in one." >&2
exit 1
EOF
chmod 755 "$HOME/.local/bin/$APP_NAME"

mkdir -p "$DATA/applications"
cat > "$DATA/applications/$APP_NAME.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=AJAZZ Config
Comment=Configure the AJAZZ AK680 MAX (web app)
Exec=$HOME/.local/bin/$APP_NAME
Icon=input-keyboard
Categories=Settings;HardwareSettings;
EOF

systemctl --user enable --now "$APP_NAME.service"
say "done: run '$APP_NAME' or start 'AJAZZ Config' from the app menu"
say "(the official-UI driver service leaves the keyboard alone unless that UI is open)"
