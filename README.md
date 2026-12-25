# AJAZZ AK680 MAX driver for Linux

Runs the **official AJAZZ keyboard driver UI** (v2.1.87, Windows-only) on
Debian/Ubuntu, for the AK680 MAX (8+8K) magnetic-switch keyboard and other
Rongyuan-based AJAZZ keyboards — wired or through the 2.4 GHz dongle.

The Windows package is an Electron UI plus a native helper, `iot_driver.exe`,
that relays HID reports. This project keeps the UI unchanged, runs it on Linux
Electron, and replaces the helper with [`driver/ajazz_iot_driver.py`](driver/ajazz_iot_driver.py),
a dependency-free Python reimplementation of its gRPC-web API over `/dev/hidraw`.
How that was recovered is in [docs/PROTOCOL.md](docs/PROTOCOL.md).

No vendor files are included here: the installer builds the app from your own
copy of the official installer.

## Install

```sh
sudo apt install python3 p7zip-full curl unzip
./install.sh ~/Downloads/Compressed/AJAZZ_AK680_MAX_8_8K_tripe_mode_RGB_magnetic_switch_keyboard_drive_V2.1.87.zip
```

(The `.exe` inside the zip works too; with no argument the script searches `~/Downloads`.)

It installs, per user:

| what | where |
|---|---|
| app (Electron 22.3.15 + vendor UI) | `~/.local/share/ajazz-driver/` |
| driver service (starts at login) | `~/.config/systemd/user/ajazz-iot-driver.service` |
| launcher / menu entry | `~/.local/bin/ajazz-driver`, "AJAZZ Driver" |
| udev rule (only if none grants access to VID `3151`) | `/etc/udev/rules.d/70-ajazz-rongyuan.rules` (asks for sudo) |

Remove with `./uninstall.sh`.

## Use

Start **AJAZZ Driver** from the app menu. Over 2.4 GHz, wake the keyboard
(press a key) if it shows as asleep; the first connection reads the whole
configuration and takes a few seconds.

Check what the driver sees:

```sh
~/.local/share/ajazz-driver/driver/ajazz_iot_driver.py \
    --devices ~/.local/share/ajazz-driver/driver/devices.toml --list
journalctl --user -u ajazz-iot-driver -f     # driver log
```

## What works

* Device detection (wired and 2.4 GHz dongle), battery and online status
* Everything the UI does through `sendMsg`/`readMsg`: key mapping, Fn layers,
  macros, magnetic-switch travel / rapid trigger / dead zones, calibration,
  lighting effects, profiles
* On-keyboard change notifications (profile, Fn layer, lighting) via the vendor
  input report
* Microphone mute buttons (`pactl`), system info widgets, UI settings storage

Not ported: music/screen-sync lighting modes, Bluetooth OTA firmware updates,
weather widget.

## Security

The driver listens on `127.0.0.1:3814` (the port the UI expects) and only
accepts requests from the Electron app (`file://` origin) or non-browser
clients, so websites cannot reach the keyboard through it. It forwards only
the vendor report of the keyboard's input interface, never keystrokes.

## ajazz-config: our own web app (WebHID)

[`web/`](web/) is a native configurator for the AK680 MAX, built on
[hmkconf](https://github.com/peppapighs/hmkconf) (GPL-3.0). It talks to the
keyboard straight from Chrome, Chromium, Edge or Brave with WebHID (USB cable or
2.4 GHz dongle), with no AJAZZ code at runtime and no network access.

```sh
./install-web.sh          # after ./install.sh, or: ./install-web.sh <AJAZZ installer>
ajazz-config              # or "AJAZZ Config" in the app menu
```

This builds the app, which needs Node.js 20.19+ or 22.12+ and npm. Without them,
install a finished build from the
[releases](https://github.com/mashateayoub/ajazz-ak680-linux/releases); the
script is all you need for that, not the whole checkout:

```sh
./install-web.sh --release          # the latest, or e.g. --release v1.0.0
```

It checks the download against the release's SHA-256 hash. The keyboard's layout
comes from AJAZZ's own app and so is not in a release: it is generated on your
computer, from the official UI if `./install.sh` installed it, otherwise from the
AJAZZ installer you add to the command (that needs `7z`, from `p7zip-full`, and
`unzip` for a `.zip`).

**To update**, run the same command again (after `git pull`, if you build it
yourself). Then close the app and start it again; there is no need to clear
Chrome's cache, as `ajazz-config` opens every new build under a new address.

It installs to `~/.local/share/ajazz-config`, serves it on
`http://127.0.0.1:4791` (user service `ajazz-config`), and opens it as an app
window. Try it without a keyboard at `/demo`.

| tab | what it does |
|---|---|
| Profiles | switch the active profile (4); export / import a profile as JSON; back up and restore the whole keyboard (all profiles, Fn layers, macros, pictures, settings) as one file |
| Remap | base layer per profile, Fn layer; keyboard, media, mouse keys |
| Performance | per-key actuation, release point, Rapid Trigger with separate press/release sensitivity, bottom dead zone; comfort/sensitive/gaming/custom preset |
| Advanced Keys | Snap Tap (SOCD) pairs, mod-tap, toggle and Dynamic Keystroke (DKS) keys |
| Macros | record or build macros of keys and mouse buttons, with the pause after every step; play them N times, while held or until pressed again |
| Calibration | live key travel; rest-position and full-travel calibration |
| Key Tester | live depth, press counter and chatter per key, switch types |
| Lighting | 19 effects plus off, brightness, speed, direction, colour or rainbow; five custom pictures with a colour for every key |
| Settings | Windows/macOS mode, anti-mistouch, RT stability, sleep timers, battery, factory reset |

While the official UI is closed, the driver service doesn't touch the keyboard,
so both can stay installed. Don't run both apps at the same time.

## Tests

```sh
python3 -m unittest discover -s tests -v
(cd web && npm test && npm run check)
```

## Releases

Pushing a tag such as `v1.0.0` runs
[`release.yml`](.github/workflows/release.yml): it tests and builds the web app,
packs it with [`tools/package_release.sh`](tools/package_release.sh) and attaches
it to a GitHub release. The script refuses a build that has the generated layout
in it, so run it from a clean checkout to make a release by hand.
