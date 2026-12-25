# ajazz-config: configure the AJAZZ AK680 MAX on Linux

A configurator for the AJAZZ AK680 MAX (8+8K) magnetic-switch keyboard. It runs
in a Chrome window on your own computer and talks to the keyboard directly, over
the USB cable or the 2.4 GHz dongle. No Windows, no Wine, no account, and it
sends nothing to the internet.

[**Download**](https://github.com/mashateayoub/ajazz-ak680-linux/releases/latest) ·
[Install guide](docs/INSTALL.md) ·
[Troubleshooting](docs/INSTALL.md#troubleshooting) ·
[Report a problem](https://github.com/mashateayoub/ajazz-ak680-linux/issues/new/choose)

![Performance tab: actuation and Rapid Trigger per key, with a live graph of the key's travel](docs/screenshots/performance.webp)

## Features

| tab | what it does |
|---|---|
| Profiles | switch between the 4 profiles; export and import one as JSON; back up and restore the whole keyboard as one file |
| Remap | base layer per profile, and the Fn layer; keyboard, media and mouse keys |
| Performance | per key: actuation point, release point, Rapid Trigger with separate press and release sensitivity, bottom dead zone; live travel graph |
| Advanced Keys | Snap Tap (SOCD) pairs, Mod-Tap, Toggle and Dynamic Keystroke (DKS) |
| Macros | record or build macros of keys and mouse buttons; play them N times, while held, or until pressed again |
| Lighting | 19 effects, brightness, speed, direction, colour or rainbow; five custom pictures with a colour for every key |
| Calibration | rest position and full travel |
| Key Tester | live depth, press counter and chatter per key |
| Settings | Windows/macOS mode, anti-mistouch, Rapid Trigger stability, sleep timers, battery, factory reset |

| Advanced Keys | Macros | Lighting |
|---|---|---|
| ![Advanced Keys tab](docs/screenshots/advanced-keys.webp) | ![Macros tab](docs/screenshots/macros.webp) | ![Lighting tab](docs/screenshots/lighting.webp) |

## Install

You need Linux with systemd, Python 3, `7z`, `curl`, `unzip`, and Chrome, Chromium,
Brave or Edge.

1. Download the **8+8K** driver zip from
   [AJAZZ's software page](https://ajazzstore.com/blogs/software/ajazz-ak680-max-wireless-driver)
   and leave it in `~/Downloads`. It is not run: the installer only reads the
   keyboard's layout from it, which can't be shipped here because it is AJAZZ's.
2. Run:

   ```sh
   sudo apt install python3 p7zip-full curl unzip      # Debian, Ubuntu, Mint
   curl -fLO https://github.com/mashateayoub/ajazz-ak680-linux/releases/latest/download/install-web.sh
   bash install-web.sh --release
   ```

   It asks for your password only to add the udev rule that lets your user open
   the keyboard.
3. Start **AJAZZ Config** from the app menu, press **Connect keyboard** and choose the
   keyboard.

The [install guide](docs/INSTALL.md) has the packages for other distributions,
updating, uninstalling, building from source and troubleshooting.

**First steps:** make a backup in *Profiles → Back Up* before you change
anything. Changes wait until you press **Apply**. To look around without a
keyboard, open <http://127.0.0.1:4791/demo>.

## Supported hardware

| | |
|---|---|
| Keyboard | AJAZZ AK680 MAX, 8+8K version (firmware id 2343). Other models are refused, not guessed at |
| Connection | USB cable (`3151:502f`) and 2.4 GHz dongle (`3151:5026`). Not Bluetooth |
| Tested with | firmware 0315, on Linux Mint 22.3 with Chrome |

Good to know:

- Lighting is shared by all four profiles. That is how the keyboard stores it.
- The keyboard ignores the "comfort / sensitive / gaming" presets of the official
  app, so there are none here. It has no gamepad mode either.
- Firmware updates, and lighting that follows music or the screen, are not
  supported.
- Not everything was tried on a real keyboard yet: macros with mouse buttons,
  macros that play "until pressed again", and restoring a backup after a factory
  reset.

## The official AJAZZ app on Linux

This repository started as a way to run AJAZZ's own Windows app (v2.1.87) on
Linux, and that still works. Its interface runs unchanged on Linux Electron, and
[a small Python service](driver/ajazz_iot_driver.py) replaces its Windows driver.
You don't need it for ajazz-config. It may be useful for other AJAZZ keyboards
made by Rongyuan (USB vendor id `3151`), but only the AK680 MAX was tested. See
[the guide](docs/INSTALL.md#the-official-ajazz-app).

Both can be installed, but don't use them at the same time: they get each other's
answers from the keyboard.

## Security and privacy

- Everything stays on your computer. The app is served on `127.0.0.1:4791`, only
  to your own machine.
- The browser asks before a page may use the keyboard, and only its
  configuration interface is opened, never what you type. The key tester and the
  macro recorder see keys the way any page does: while their window has focus.
- The install script checks the SHA-256 hash of the download.

## Development

[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) covers building, tests and releases;
[docs/PROTOCOL.md](docs/PROTOCOL.md) is the keyboard's protocol as recovered
from the official app and checked on the keyboard.

## Licence

GPL-3.0. The web app is based on [hmkconf](https://github.com/peppapighs/hmkconf);
see [NOTICE](NOTICE). Not affiliated with or endorsed by AJAZZ. No AJAZZ files are
included. Use at your own risk.
