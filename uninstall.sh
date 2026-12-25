#!/usr/bin/env bash
# Remove everything install.sh created (keyboard settings stored on the keyboard are kept).
# For the web app: ./install-web.sh --uninstall
set -euo pipefail
APP_NAME="ajazz-driver"
DATA="${XDG_DATA_HOME:-$HOME/.local/share}"
CONF="${XDG_CONFIG_HOME:-$HOME/.config}"

systemctl --user disable --now ajazz-iot-driver.service 2>/dev/null || true
rm -f "$CONF/systemd/user/ajazz-iot-driver.service"
systemctl --user daemon-reload 2>/dev/null || true
rm -rf "$DATA/$APP_NAME"
rm -f "$HOME/.local/bin/$APP_NAME" "$DATA/applications/$APP_NAME.desktop"
rm -rf "${XDG_CACHE_HOME:-$HOME/.cache}/$APP_NAME"
echo "removed. UI settings remain in '$CONF/AJAZZ Driver' and"
echo "'${XDG_STATE_HOME:-$HOME/.local/state}/ajazz-driver' (delete both to reset the UI)."
if [[ -f /etc/udev/rules.d/70-ajazz-rongyuan.rules ]]; then
    echo "to also remove the udev rule: sudo rm /etc/udev/rules.d/70-ajazz-rongyuan.rules"
fi
