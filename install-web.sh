#!/usr/bin/env bash
# Install ajazz-config, the web configurator (WebHID), per user.
#
# usage: ./install-web.sh --release [TAG] [path/to/AJAZZ-installer.exe|.zip]
#            download a finished build (TAG is like v1.0.0; default: the latest); this
#            script is all that is needed for it, no checkout and no Node.js
#        ./install-web.sh [path/to/AJAZZ-installer.exe|.zip]
#            build it from this checkout (needs Node.js and npm)
#        ./install-web.sh --uninstall
#
# The keyboard layout is generated from the official AJAZZ driver UI. It is
# taken from the installer you pass, otherwise from the app installed by
# ./install.sh, otherwise from an AJAZZ installer found in ~/Downloads.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_NAME="ajazz-config"
DATA="${XDG_DATA_HOME:-$HOME/.local/share}"
CONF="${XDG_CONFIG_HOME:-$HOME/.config}"
PREFIX="$DATA/$APP_NAME"
PORT=4791
DEVICE_JSON="$HERE/web/src/lib/ajazz/devices/ak680max.json"
RELEASES="${AJAZZ_CONFIG_RELEASES:-https://github.com/mashateayoub/ajazz-ak680-linux/releases}"
ASSET="ajazz-config.tar.gz"
INSTALLER_PAGE="https://ajazzstore.com/blogs/software/ajazz-ak680-max-wireless-driver"

say() { printf '\033[1;34m==>\033[0m %s\n' "$*"; }
die() { printf '\033[1;31merror:\033[0m %s\n' "$*" >&2; exit 1; }

uninstall() {
    systemctl --user disable --now "$APP_NAME.service" 2>/dev/null || true
    rm -f "$CONF/systemd/user/$APP_NAME.service"
    systemctl --user daemon-reload 2>/dev/null || true
    rm -rf "$PREFIX"
    rm -f "$HOME/.local/bin/$APP_NAME" "$DATA/applications/$APP_NAME.desktop"
    say "removed. The settings on the keyboard are kept."
    if [[ -f /etc/udev/rules.d/70-ajazz-rongyuan.rules ]]; then
        say "to also remove the udev rule: sudo rm /etc/udev/rules.d/70-ajazz-rongyuan.rules"
    fi
}

if [[ "${1:-}" == --uninstall ]]; then
    [[ $# -eq 1 ]] || die "--uninstall takes no other arguments"
    uninstall
    exit
fi

release=""
installer=""
for arg in "$@"; do
    case "$arg" in
        --release) release="latest" ;;
        --release=?*) release="${arg#--release=}" ;;
        v[0-9]*)
            [[ "$release" == latest && -z "$installer" ]] || die "a release tag goes right after --release: $arg"
            release="$arg" ;;
        -*) die "unknown option $arg (see the top of this script)" ;;
        *) [[ -z "$installer" ]] || die "more than one installer given"; installer="$arg" ;;
    esac
done
[[ -z "$release" || "$release" =~ ^[A-Za-z0-9._-]+$ ]] || die "bad release tag: $release"

command -v python3 >/dev/null || die "missing python3"
if [[ -n "$release" ]]; then
    for c in curl tar sha256sum; do command -v "$c" >/dev/null || die "missing $c"; done
else
    for c in node npm; do
        command -v "$c" >/dev/null || die "missing $c (or use --release to install a finished build)"
    done
    # Vite 8 needs Node ^20.19 or >=22.12
    node -e 'const [a,b]=process.versions.node.split(".").map(Number);
      process.exit((a===20&&b>=19)||(a===22&&b>=12)||a>22?0:1)' ||
        die "Node.js $(node --version) is too old: need 20.19+ or 22.12+ (e.g. via nvm), or use --release"
fi

# Quote a path for a systemd unit line (systemd.syntax) / a .desktop Exec key.
sd_quote() { local v="${1//\\/\\\\}"; v="${v//\"/\\\"}"; v="${v//%/%%}"; printf '"%s"' "$v"; }
desktop_quote() {
    local v="${1//\\/\\\\}"; v="${v//\"/\\\"}"; v="${v//\`/\\\`}"; v="${v//\$/\\\$}"
    v="\"$v\""; v="${v//\\/\\\\}"; printf '%s' "${v//%/%%}"
}

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# 1. where the keyboard layout comes from: checked first, so nothing is
# downloaded or built in vain
bundle=""
if [[ -z "$installer" ]]; then
    for f in "$DATA"/ajazz-driver/electron/resources/app/dist/static/js/main_*.js; do
        [[ -f "$f" ]] && bundle="$f"
    done
fi
if [[ -z "$bundle" ]]; then
    if [[ -z "$installer" && -d "$HOME/Downloads" ]]; then
        # AJAZZ_AK680_MAX_8_8K_….zip or AJAZZ_AK680MAX(8+8K) ….exe
        installer="$(find "$HOME/Downloads" -maxdepth 3 -type f -iname 'AJAZZ*AK680*8?8K*' \
            \( -iname '*.zip' -o -iname '*.exe' \) -print -quit 2>/dev/null || true)"
        [[ -z "$installer" ]] || say "using $installer"
    fi
    [[ -n "$installer" ]] || die "the AJAZZ driver installer is needed for the keyboard's layout.
       Download the 8+8K version to ~/Downloads and run this again:
       $INSTALLER_PAGE"
    [[ -f "$installer" ]] || die "no such file: $installer"
    command -v 7z >/dev/null || die "missing 7z (Debian/Ubuntu: sudo apt install p7zip-full)"
    [[ "$installer" != *.zip ]] || command -v unzip >/dev/null || die "missing unzip"
fi

# 2. where the finished parts come from
if [[ -n "$release" ]]; then
    if [[ "$release" == latest ]]; then url="$RELEASES/latest/download"; else url="$RELEASES/download/$release"; fi
    say "downloading $ASSET ($release)"
    for f in "$ASSET" "$ASSET.sha256"; do
        curl -fsSL --retry 2 -o "$WORK/$f" "$url/$f" || die "could not download $url/$f"
    done
    # only the hash is taken from the file, not the name it is for
    read -r want _ < "$WORK/$ASSET.sha256" || true
    [[ "$want" =~ ^[0-9a-f]{64}$ ]] || die "$ASSET.sha256 holds no SHA-256 hash"
    echo "$want  $WORK/$ASSET" | sha256sum --check --quiet - >/dev/null 2>&1 ||
        die "the download is damaged: its SHA-256 hash is wrong"
    mkdir "$WORK/release"
    tar -xzf "$WORK/$ASSET" -C "$WORK/release" --no-same-owner
    SRC="$WORK/release/ajazz-config"
    BUILD="$SRC/build"
    [[ -f "$BUILD/index.html" ]] || die "the release holds no web app"
    # served next to the app, which loads it when it starts
    DEVICE_JSON="$BUILD/devices/ak680max.json"
    SERVE="$SRC/serve.py" EXTRACT="$SRC/extract_layout.py" UDEV="$SRC/70-ajazz-rongyuan.rules"
else
    BUILD="$HERE/web/build"
    SERVE="$HERE/web/serve.py" EXTRACT="$HERE/tools/extract_layout.py" UDEV="$HERE/udev/70-ajazz-rongyuan.rules"
fi

# 3. vendor UI bundle -> device description
if [[ -z "$bundle" ]]; then
    say "unpacking $(basename "$installer")"
    src="$installer"
    if [[ "$src" == *.zip ]]; then
        unzip -q "$src" -d "$WORK/zip"
        src="$(find "$WORK/zip" -iname '*.exe' | head -n1)"
        [[ -n "$src" ]] || die "there is no .exe in $installer"
    fi
    7z x -y -o"$WORK/nsis" "$src" >/dev/null || die "could not unpack $src"
    payload="$(find "$WORK/nsis" -name 'app-*.7z' | head -n1)"
    [[ -n "$payload" ]] || die "$src is not the AJAZZ driver installer"
    7z x -y -o"$WORK/app" "$payload" >/dev/null
    bundle="$(find "$WORK/app" -path '*dist/static/js/main_*.js' | head -n1)"
fi
[[ -f "$bundle" ]] || die "could not find the AJAZZ UI bundle"
say "generating keyboard layout from $(basename "$bundle")"
mkdir -p "$(dirname "$DEVICE_JSON")"
python3 -I "$EXTRACT" "$bundle" "$DEVICE_JSON"

# 4. build
if [[ -z "$release" ]]; then
    say "building the web app (npm ci && npm run build)"
    (cd "$HERE/web" && npm ci --no-audit --no-fund && npm test && npm run build)
fi

# 5. install
say "installing to $PREFIX"
rm -rf "$PREFIX.new"
mkdir -p "$PREFIX.new"
cp -a "$BUILD" "$PREFIX.new/build"
# the launcher uses this time to keep Chrome from showing a cached older build
touch "$PREFIX.new/build/index.html"
install -m 755 "$SERVE" "$PREFIX.new/serve.py"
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
for b in google-chrome google-chrome-stable chromium chromium-browser brave-browser brave \\
    microsoft-edge microsoft-edge-stable; do
    if command -v "\$b" >/dev/null 2>&1; then exec "\$b" --app="\$url" "\$@"; fi
done
echo "No Chrome, Chromium, Brave or Edge found (Firefox has no WebHID). Open \$url in one." >&2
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
    sudo install -m 644 "$UDEV" /etc/udev/rules.d/
    sudo udevadm control --reload-rules
    sudo udevadm trigger --subsystem-match=hidraw
else
    say "udev access rule for VID 0x3151 already present"
fi

systemctl --user enable --now "$APP_NAME.service"
say "done: start 'AJAZZ Config' from the app menu, or run $HOME/.local/bin/$APP_NAME"
say "(the official-UI driver service leaves the keyboard alone unless that UI is open)"
