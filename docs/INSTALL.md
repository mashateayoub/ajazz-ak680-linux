# Install guide

- [What you need](#what-you-need)
- [Install](#install)
- [Connect the keyboard](#connect-the-keyboard)
- [Update](#update)
- [Uninstall](#uninstall)
- [Build from source](#build-from-source)
- [Troubleshooting](#troubleshooting)
- [The official AJAZZ app](#the-official-ajazz-app)

## What you need

- The AJAZZ AK680 MAX, 8+8K version, with its USB cable or 2.4 GHz dongle.
- Chrome, Chromium, Brave or Edge. Firefox can't be used: it has no WebHID, the
  browser feature that talks to the keyboard.
- Linux with systemd, and these programs:

  | distribution | command |
  |---|---|
  | Debian, Ubuntu, Mint | `sudo apt install python3 p7zip-full curl unzip` |
  | Fedora | `sudo dnf install python3 p7zip p7zip-plugins curl unzip` |
  | Arch | `sudo pacman -S --needed python 7zip curl unzip` |

  It was tested on Linux Mint 22.3. The others should work, but were not tried;
  please [report](https://github.com/mashateayoub/ajazz-ak680-linux/issues/new/choose)
  what doesn't.

- The official AJAZZ driver, as a file. Nothing in it is run. The installer reads
  the keyboard's layout from it, on your computer, because that belongs to AJAZZ
  and can't be part of this project.

## Install

1. Open [AJAZZ's software page](https://ajazzstore.com/blogs/software/ajazz-ak680-max-wireless-driver)
   and download the **8+8K** version
   (`AJAZZ_AK680_MAX_8_8K_tripe_mode_RGB_magnetic_switch_keyboard_drive_V2.1.87.zip`,
   69 MB). Leave it in `~/Downloads`; there is no need to unpack it.

2. Download the install script and run it:

   ```sh
   curl -fLO https://github.com/mashateayoub/ajazz-ak680-linux/releases/latest/download/install-web.sh
   bash install-web.sh --release
   ```

   Is the AJAZZ file somewhere else? Add its path:

   ```sh
   bash install-web.sh --release /path/to/AJAZZ_AK680_MAX_8_8K….zip
   ```

The script installs for your user only. It asks for your password (`sudo`) once,
if no udev rule for the keyboard exists yet.

| what | where |
|---|---|
| the app | `~/.local/share/ajazz-config/` |
| local web server, `127.0.0.1:4791`, starts at login | `~/.config/systemd/user/ajazz-config.service` |
| launcher and menu entry | `~/.local/bin/ajazz-config`, "AJAZZ Config" |
| permission to open the keyboard | `/etc/udev/rules.d/70-ajazz-rongyuan.rules` |

## Connect the keyboard

1. Start **AJAZZ Config** from the app menu.
2. On the dongle, press a key first, so that the keyboard is awake.
3. Press **Connect keyboard**, choose the keyboard in the browser's list and confirm. The
   browser remembers it.
4. Go to **Profiles → Back Up** and save the file somewhere safe. **Restore…**
   brings everything back later.

Changes are collected until you press **Apply** at the top; **Discard** drops
them. With both the cable and the dongle plugged in, the app uses the cable.

## Update

Run the same two commands again, then close the app window and start it again.
The settings are on the keyboard, so nothing is lost. The number of the installed
version is at the bottom left of the app.

For one particular version: `bash install-web.sh --release v1.0.0`

## Uninstall

```sh
bash install-web.sh --uninstall
```

The settings on the keyboard are kept. The script tells you how to remove the
udev rule too; keep that if you still use the official app.

## Build from source

Needs Node.js 20.19+ or 22.12+ and npm, as well as the programs above.

```sh
git clone https://github.com/mashateayoub/ajazz-ak680-linux
cd ajazz-ak680-linux
./install-web.sh
```

To update: `git pull`, then `./install-web.sh` again.

## Troubleshooting

**The keyboard is not in the browser's list**
- On the dongle: press a key to wake the keyboard, and check that its switch is
  set to 2.4 GHz. Or use the cable. Bluetooth doesn't work.
- Unplug the dongle or cable and plug it in again. The udev rule only takes
  effect then on some systems.
- Look for the keyboard with `lsusb -d 3151:`. It should be `3151:5026` (dongle)
  or `3151:502f` (cable).
- A browser installed as a Snap or Flatpak may not be allowed to open USB
  devices. Try one from a `.deb`, `.rpm` or your distribution's own packages.

**"Failed to open the device", or it connects and then fails**
- Your user may lack the permission. This should list the udev rule:

  ```sh
  grep -ril 3151 /etc/udev/rules.d /usr/lib/udev/rules.d
  ```

  If it prints nothing, run the install script again. If it does, unplug the
  keyboard and plug it in again, or log out and in.
- Close every other tab or app that uses the keyboard, including the official
  AJAZZ app. Two programs at once get each other's answers.

**"Unsupported keyboard"**: another model than the AK680 MAX 8+8K. It is refused
on purpose, because the wrong settings could be written to it.

**"The keyboard's layout is missing"**: run the install script again.

**The app window stays empty or shows an error page**: check the local server.

```sh
systemctl --user restart ajazz-config
systemctl --user status ajazz-config
```

**"Your window is too small"**: the app needs 1024 × 560 pixels. Make the window
larger, or zoom out with <kbd>Ctrl</kbd> + <kbd>-</kbd>.

**`ajazz-config: command not found`**: `~/.local/bin` is not in your `PATH`. Use the
menu entry, or run `~/.local/bin/ajazz-config`.

**A key feels wrong or doesn't trigger**: check its depth in *Key Tester*, then use
*Calibration*. If the settings are beyond repair, restore your backup, or use
*Settings → Factory Reset*, which erases everything stored on the keyboard.

Still stuck? [Open an issue](https://github.com/mashateayoub/ajazz-ak680-linux/issues/new/choose)
with the version at the bottom left of the app.

## The official AJAZZ app

AJAZZ's own Windows app (v2.1.87) also runs on Linux. You don't need it for
ajazz-config.

```sh
git clone https://github.com/mashateayoub/ajazz-ak680-linux
cd ajazz-ak680-linux
./install.sh            # finds the AJAZZ zip in ~/Downloads, or add its path
```

Then start **AJAZZ Driver** from the app menu. The first connection reads the
whole configuration and takes a few seconds.

| what | where |
|---|---|
| app (Electron 22.3.15 and AJAZZ's interface) | `~/.local/share/ajazz-driver/` |
| driver service, starts at login | `~/.config/systemd/user/ajazz-iot-driver.service` |
| launcher and menu entry | `~/.local/bin/ajazz-driver`, "AJAZZ Driver" |

What works: device detection, battery, key mapping, Fn layers, macros, magnetic
switch settings, calibration, lighting effects, profiles, microphone mute
(`pactl`). Not ported: lighting that follows music or the screen, firmware
updates, the weather widget.

The service listens on `127.0.0.1:3814`, the port the app expects, and only
accepts requests from the Electron app or from programs that aren't browsers, so
websites can't reach the keyboard through it. It leaves the keyboard alone while
the app is closed. It never forwards keystrokes.

To see what it finds, and its log:

```sh
~/.local/share/ajazz-driver/driver/ajazz_iot_driver.py \
    --devices ~/.local/share/ajazz-driver/driver/devices.toml --list
journalctl --user -u ajazz-iot-driver -f
```

Remove it with `./uninstall.sh`.
