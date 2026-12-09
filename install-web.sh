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
# Vite 8 needs Node ^20.19 or >=22.12
node -e 'const [a,b]=process.versions.node.split(".").map(Number);
  process.exit((a===20&&b>=19)||(a===22&&b>=12)||a>22?0:1)' ||
    die "Node.js $(node --version) is too old: need 20.19+ or 22.12+ (e.g. via nvm)"

# Quote a path for a systemd unit line (systemd.syntax) / a .desktop Exec key.
sd_quote() { local v="${1//\\/\\\\}"; v="${v//\"/\\\"}"; v="${v//%/%%}"; printf '"%s"' "$v"; }
desktop_quote() {
    local v="${1//\\/\\\\}"; v="${v//\"/\\\"}"; v="${v//\`/\\\`}"; v="${v//\$/\\\$}"
    v="\"$v\""; v="${v//\\/\\\\}"; printf '%s' "${v//%/%%}"
}

# 1. vendor UI bundle -> device description
# An installer given on the command line wins; otherwise use the official UI
# installed by ./install.sh.
bundle=""
if [[ -z "${1:-}" ]]; then
    for f in "$DATA"/ajazz-driver/electron/resources/app/dist/static/js/main_*.js; do
        [[ -f "$f" ]] && bundle="$f"
    done
fi
WORK=""
cleanup() { if [[ -n "$WORK" ]]; then rm -rf "$WORK"; fi; }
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
ExecStart=/usr/bin/env python3 -I $(sd_quote "$PREFIX/serve.py") --port $PORT $(sd_quote "$PREFIX/build")
Restart=on-failure

[Install]
WantedBy=default.target
EOF
systemctl --user daemon-reload
# pick up a new serve.py if the server is already running
systemctl --user try-restart "$APP_NAME.service"

mkdir -p "$HOME/.local/bin"
cat > "$HOME/.local/bin/$APP_NAME" <<EOF
#!/bin/sh
# Start the local server and open ajazz-config in a Chromium-based browser.
systemctl --user start $APP_NAME.service
# the build's timestamp in the URL: Chrome never reuses a cached page from an
# older install (older builds were served without cache headers)
v=\$(stat -c %Y $(printf "%q" "$PREFIX/build/index.html") 2>/dev/null || echo 0)
url="http://127.0.0.1:$PORT/?v=\$v"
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
Exec=$(desktop_quote "$HOME/.local/bin/$APP_NAME")
Icon=input-keyboard
Categories=Settings;HardwareSettings;
EOF

# The browser needs read/write access to the keyboard's hidraw nodes.
if ! grep -rqsi '3151' /etc/udev/rules.d /usr/lib/udev/rules.d /lib/udev/rules.d 2>/dev/null; then
    say "installing udev rule for VID 0x3151 (needs sudo)"
    sudo install -m 644 "$HERE/udev/70-ajazz-rongyuan.rules" /etc/udev/rules.d/
    sudo udevadm control --reload-rules
    sudo udevadm trigger --subsystem-match=hidraw
else
    say "udev access rule for VID 0x3151 already present"
fi

systemctl --user enable --now "$APP_NAME.service"
say "done: run '$APP_NAME' or start 'AJAZZ Config' from the app menu"
say "(the official-UI driver service leaves the keyboard alone unless that UI is open)"
