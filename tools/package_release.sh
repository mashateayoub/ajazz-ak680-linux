#!/usr/bin/env bash
# Build the web app and pack it for a release (used by .github/workflows/release.yml).
#
# usage: tools/package_release.sh OUT_DIR
#
# Writes ajazz-config.tar.gz and its SHA-256 file. The keyboard description is
# generated from vendor files, so it must not be in there: a build that has
# one built in is refused.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
[[ $# -eq 1 ]] || { sed -n '4p' "$0" >&2; exit 2; }
mkdir -p "$1"
OUT="$(cd "$1" && pwd)"

shopt -s nullglob
vendor=("$HERE"/web/src/lib/ajazz/devices/*.json)
if (( ${#vendor[@]} )); then
    echo "error: ${vendor[*]} is generated from vendor files; build a release from a clean checkout" >&2
    exit 1
fi

(cd "$HERE/web" && npm run build)

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
P="$WORK/ajazz-config"
mkdir "$P"
cp -a "$HERE/web/build" "$P/build"
cp "$HERE/web/serve.py" "$HERE/tools/extract_layout.py" "$HERE/udev/70-ajazz-rongyuan.rules" \
    "$HERE/NOTICE" "$P/"
cp "$HERE/web/LICENSE" "$P/LICENSE"   # the web app is GPL-3.0
cat > "$P/SOURCE" <<EOF
Source: https://github.com/mashateayoub/ajazz-ak680-linux
Commit: $(git -C "$HERE" rev-parse HEAD)
EOF
tar -C "$WORK" --owner=0 --group=0 --numeric-owner -czf "$OUT/ajazz-config.tar.gz" ajazz-config
(cd "$OUT" && sha256sum ajazz-config.tar.gz > ajazz-config.tar.gz.sha256 && cat ajazz-config.tar.gz.sha256)
