# AJAZZ / Rongyuan driver internals (recovered)

Source analysed: `AJAZZ_AK680MAX(8+8K) 三模RGB磁轴__键盘驱动_V2.1.87.exe`
(SHA-256 `2a3c7686dd565ae8747e37dfa13e43ed228dc1e93a9fecbca165963d6bb40871`).

## Architecture

```
NSIS installer (electron-builder)
└── $PLUGINSDIR/app-32.7z
    ├── AJAZZ Driver.exe            Electron 22.3.15 (Chromium 108)
    └── resources/app/
        ├── main_dist/main.js       Electron main process (portable; sets --no-sandbox itself)
        ├── dist/                   React UI ("Quantum Mechanical Kit", Rongyuan 容圆)
        ├── company/company_AJAZZMOUSE/   branding
        └── iot_driver.exe          Rust (tokio + tonic-web) HID relay, i686 PE
```

The UI holds the whole keyboard protocol (key maps, magnetic-switch travel,
rapid trigger, RGB, macros …).  It talks gRPC-web (**text** mode, i.e.
`application/grpc-web-text`, base64 frames) to `http://127.0.0.1:3814`,
service `driver.DriverGrpc`.  `iot_driver.exe` only moves bytes between that
API and HID.  So the Linux port is:

* run the unmodified UI on Linux Electron 22.3.15, from `resources/app`
  (so `app.isPackaged` is true — otherwise main.js loads `localhost:8080`
  and opens DevTools);
* replace `iot_driver.exe` with `driver/ajazz_iot_driver.py` (hidraw).

On Linux the UI's OS detector (`navigator.userAgent`) returns `undefined`, so
it never tries to launch or kill a driver itself (the Windows `tasklist` /
`taskkill` path is wrapped in try/catch and the macOS `spawn` path is not
taken).  The driver therefore runs as a systemd user service.

## gRPC surface (`driver.proto`)

Recovered from the google-protobuf generated code in the UI bundle; see
[`driver/driver.proto`](../driver/driver.proto).

| RPC | kind | request → response | Linux implementation |
|---|---|---|---|
| watchDevList | server stream | Empty → DeviceList | hidraw enumeration + hot-plug polling |
| sendMsg / sendRawFeature | unary | SendMsg → ResSend | HID SET_FEATURE (65 B, report ID 0) |
| readMsg / readRawFeature | unary | ReadMsg → ResRead | HID GET_FEATURE |
| watchVender | server stream | Empty → VenderMsg | input reports of the vendor collection only |
| insertDb / getItemFromDb / getAllKeysFromDb / getAllValuesFromDb / deleteItemFromDb | unary | | JSON key/value files (vendor used sled) |
| watchSystemInfo | server stream | Empty → SystemInfo | /proc, statvfs, thermal zones |
| muteMicrophone / toggleMicrophoneMute / getMicrophoneMute | unary | | `pactl` |
| getVersion | unary | Empty → Version | `v187` |
| setLightType | unary | SetLight → Empty | no-op (music/screen-sync lighting not ported) |
| upgradeOTAGATT | server stream | OTAUpgrade → Progress | refused (no firmware flashing) |
| changeWirelessLoopStatus | unary | WirelessLoopStatus → Empty | pauses dongle polling |
| cleanDev | unary | ReadMsg → ResSend | closes the cached handle |
| getWeather | unary | WeatherReq → WeatherRes | returns an error JSON |

## HID framing

* Vendor interface: usage page `0xFFFF`, usage `0x02`, USB interface 2,
  one 64-byte feature report without report IDs.
* The UI sends 64-byte commands; the driver prepends report ID `0x00`
  (65 bytes total, `featureReportByteLength: 65` in the UI's device table).
* hidapi wrappers in the binary: `0x8b0720` → `HidD_SetFeature`,
  `0x8afc90` → `DeviceIoControl(IOCTL_HID_GET_FEATURE 0xB0192)`,
  `0x8b07e0` → `WriteFile`, `0x8b05e0` → `ReadFile`.

### Checksums (`CheckSumType`)

Inlined three times in the binary (e.g. `0x4540af`–`0x45416f`):

| type | rule (payload = bytes after the report ID) |
|---|---|
| `BIT7` (0) | `payload[7] = ~(payload[0] + … + payload[6]) & 0xFF` |
| `BIT8` (1) | `payload[8] = ~(payload[0] + … + payload[7]) & 0xFF` |
| `NONE` (2) | unchanged |

When a device has no report-ID byte the same rule applies from offset 0
(the binary checks a per-device flag at `[dev+0x26]`).

## Device table

`iot_driver.exe` embeds a TOML table (`support`, `boot`, `vender` sections,
182 entries).  `tools/extract_device_table.py` copies it out of the user's own
installer at install time.  The AK680 MAX family:

| PID | role | interface | notes |
|---|---|---|---|
| `0x5026` | 2.4 GHz dongle | 2 | `dongle_common = true` |
| `0x502D` / `0x502F` | wired (USB) | 2 | |
| `0x5027` | Bluetooth | — | usage page `0xFF55`, usage `0x202` |

The UI maps a device to its UI profile by **firmware device id**, not PID.
AK680 MAX ids in the bundled table: 2336, 2343, 2371 (and others per
revision).  For keyboards behind a shared dongle the driver reports
`keyboardId = 0x80000000 | id` and the UI table stores `-(0x80000000 | id)`.

## Wireless dongle (`dongle_common`)

The 2.4 GHz dongle (`3151:5026`) can pair a keyboard and a mouse ("slots").
Commands for the paired device are relayed; the dongle has its own commands.
All dongle commands are 1–2 byte feature reports **without checksum**.

| command | meaning | where found |
|---|---|---|
| `[0xF7]` | dongle status (reply below); vendor retries while the reply is all zeros | `.rdata 0x8e55d4`, poll fn `0x5766c0` |
| `[0xF6, code]` | route following traffic to a slot: `code = 0x0D050A >> (8·slot)` → keyboard `0x0A`, mouse `0x05`, dongle `0x0D`; then sleep 10 ms; cached per device | `FUN_0056adb0` |
| `[0xFC]` | copy the paired device's last reply into the feature buffer | `.rdata 0x8e4984`, `FUN_0056c520` |
| `[0xFE, 0x40]` | sent (then 10 ms) before the id query | `FUN_0056ab90` |

`0xF7` reply (decoder at `0x576961`):

| byte | meaning |
|---|---|
| r[1] | keyboard-slot battery % |
| r[2] | mouse-slot battery % |
| r[3] | `0` → keyboard slot online |
| r[4] | `0` → mouse slot online |
| r[5] | `1` → idle / reply ready; drops to `0` while a relayed command is in flight |
| r[6] | `1`/`3` → keyboard slot reported, `2` → mouse slot |

Relayed transaction (vendor: `FUN_0056d160` → `FUN_0056bb30` → `FUN_0056c520`):

1. poll `[0xF7]` until the target slot is online (15 × 100 ms, else `"dev is not online"`);
2. `[0xF6, code]` if the routed slot changed, sleep 10 ms;
3. send the UI's 64-byte command (with its checksum);
4. poll `[0xF7]` until r[5] == 1 (vendor: 100 ms steps, 15 tries, `"f7 wait read timeout"`;
   measured ≈7 ms, ≈140 ms when the keyboard wakes);
5. `[0xFC]`, short sleep, GET_FEATURE → the keyboard's reply.

Device id through the dongle (`0x56d900`): `[0xFE,0x40]`, route, `[0x8F]` (BIT7),
fetch; `id = u32_le(reply[1..5])`, then the driver sets bit 31
(`or byte [id+3], 0x80`) → `keyboardId = 0x80000000 | id`.

Verified on hardware (AK680 MAX on dongle `3151:5026`):

```
F7  -> 01 37 64 00 01 01 01   keyboard slot online, battery 0x37 = 55 %
8F  -> 8f 27 09 00 00 …       id 0x0927 = 2343 ("ry5088_sg9005_8k_1k_002", AK680 MAX)
```

Wired devices use the same `[0x8F]` query without relaying and without bit 31.

The vendor's `[0xF7]` wireless loop is paused by `changeWirelessLoopStatus(lock=true)`
while the UI runs long operations; the Linux driver honours that.

### Not ported

`setLightType` (music / screen-colour sync lighting: the driver streams
`SET_AUDIO 0x0D` / `SET_WINDOS 0x0E` packets computed from audio and screen
capture) and `upgradeOTAGATT` (BLE firmware update) are not implemented.

## Vendor events (`watchVender`)

The keyboard reports changes made on the keyboard itself on the `0xFFFF/0x01`
collection of USB interface 1 (input report ID 5, 31 bytes).  The Linux driver
forwards only that report ID; keyboard (ID 1) and mouse (ID 6) reports on the
same interface are dropped so keystrokes never leave the kernel.  The web app
opens the same interface through WebHID (`decodeVendorEvent` in
`web/src/lib/ajazz/events.ts`).

Bytes after the report ID (decoder near offset 2474006 of `main_cb7c89f1.js`):

| bytes | meaning |
|---|---|
| `1B lo hi key` | live travel of one key: u16 LE, then the matrix index. Sent only after `[27, 1]`, until `[27, 0]` |
| `01 p 00` | profile switched |
| `03 x 00`, `03 x 02` | OS mode: bit 1 of `x` set = Mac |
| `03 x 04`, `03 x 09` | power saving / normal mode |
| `03 x 08` | Fn layer: low nibble of `x` |
| `04`–`07 …` | lighting changed (effect, brightness, speed, colour) |
| `08`–`0B …` | side light changed (not on this keyboard) |
| `0D 00 00` | factory reset |
| `0F 01 00` / `0F 00 00` | a long operation started / ended |
| `13 00 00` | sleep times changed |
| `1D m …` | magnetism preset: 0 comfort, 1 sensitive, 2 gaming, 3 custom (not on the AK680 MAX, see below) |
| `2C …`, `2F …`, `80 …` | screen, audio, microphone and program-launch keys |

The events say what changed, not the new values: the UI waits 500 ms for the
events to settle and reads that setting again.

## Configuration protocol (AK680 MAX, "keyboard3123")

What the UI sends through `sendMsg`, recovered for the web app
(`web/src/lib/ajazz/protocol.ts`).  The UI picks a protocol class per firmware
name; for `ry5088_sg9005_8k_1k_002` (id 2343) the effective chain is
`Ywa > gya > Hia > xia > hUe > OM > tM > VT > OT > cT > WR > ER`
(class definitions at byte offsets 13711915, 13464097, 13418546, 13350772,
9399336, 7158283, 7136666, 7117828, 7090626, 7070262, 7053278, 7003556 of
`main_cb7c89f1.js`); a method or constant is taken from the first class in
that order that defines it.  All commands are 64-byte feature reports, BIT7
checksum unless noted; byte 0 is the command, `SET` = n, `GET` = n | 0x80.

| command | SET / GET | layout |
|---|---|---|
| reset | 1 / – | `[1]` factory reset |
| profile | 4 / 132 | `[4, p]`, reply `r[1] = p` (0..3) |
| lighting | 7 / 135 | `[7, mode, 4-speed, brightness 0..4, option<<4 \| 7 (colour) or 8 (rainbow), R, G, B]`, **BIT8**, 50 ms pre-delay; white is sent as `FA FF FA` |
| options | 9 / 137 | `[9, os (0 win, 1 mac, 2 ios, 3 android), fnIndex, antiTouch, RTStab 0..4]` |
| keymap | 10 / 138 | read one key `[138, profile, index, 0, sub-layer]` → keycode at reply bytes 8..11 (reply echoes the header; verified on hardware); whole pages of 16 keycodes `[138, profile, 255, page 0..7, sub-layer]`, raw data without a header; write one key: `[10, profile, index, 0, 0, 1, sub-layer, chk, k0, k1, k2, k3]` |
| macro | 11 / 139 | read `[139, n, page 0..3]`; write `[11, n, page, 56, last, 0, 0, chk]` + 56 bytes |
| custom picture | 12 / 140 | R, G, B of matrix slots 0..125. Read `[140, picture 0..4, 255, page 0..5]` → 64 raw bytes; write `[12, picture, 255, page 0..6, 56 (42 on the last), last, 0, chk]` + colours; one key: `[12, picture, index, 0, 0, 0, 0, chk, R, G, B]`. Shown by lighting mode 13, picture number in the high nibble of the option byte. From the vendor code |
| Fn layer | 16 / 144 | read one key `[144, os, fnIndex, index]` → keycode at bytes 8..11 (verified); write `[16, os (0 win, 1 mac, 2 android, 3 ios), fnIndex, index, …, k0..k3 at 8..11]` |
| sleep | 17 / 145 | u16 LE seconds at bytes 8, 10, 12, 14: BT, 2.4 GHz, BT deep, 2.4 GHz deep (0 = never) |
| live travel push | 27 | `[27, on]`; reports arrive as vendor events (see above) |
| calibration | 28, 30 | rest: `[28,1]`, 2 s, `[28,0]`; full travel: `[30,1]`, press every key, `[30,0]` |
| magnetism preset | 29 / 157 | `[29, preset (comfort, sensitive, gaming, custom), keyboardDisable, gamepadEnable]`. Not on this keyboard, see below |
| per-key arrays | 101 / 229 | see below |
| battery | dongle `[F7]` | `r[1]` % (the vendor UI uses this; command 130 always answers 100 on this keyboard) |
| version | – / 143 | the `[0x8F]` reply; `u16_le(r[7..8])` |

**No travel presets on the AK680 MAX.** Checked with firmware 0x0315: after
`[29, 1]`, `[29, 2]` and `[29, 3]` the read is unchanged, and `[157, 9, 9, 9]`
is answered with its own arguments, as is a command that doesn't exist (`[200,
1, 2, 3]`), so 157 is not implemented.  The per-key travel arrays always apply.
The official UI sends both commands without looking at the result.

**No gamepad mode on the AK680 MAX.** Other keyboards with this firmware family
can act as a controller (`gamepadEnable`, key mode 6, keycodes of type 21).
The official UI offers none of it for this one (the device's `otherSetting` has
no `gmaepad` entry).  The dongle's (3151:5026) USB descriptors contain no
gamepad or joystick collection, and on a cable (3151:502F) Linux registers the
same input devices as for the dongle: keyboard, mouse, consumer, system control
and the vendor collection.  Not tried: whether setting `gamepadEnable` makes the
keyboard come back with other descriptors.  The web app has no gamepad settings.
`keyboardDisable` belongs to the same feature: it
stops normal key output and is never set by the app.

Keycodes are 4 bytes `[type, b1, b2, b3]`: type 0 keyboard (`b2` = HID
usage, modifiers as usages 0xE0..0xE7), 1 mouse (`b2` = 240 + button),
3 consumer (`b2..b3` = usage, LE), 8 profile, 9 macro, 10 special
(`[10,1,0,0]` = Fn), 13 lighting, 14 connection, 22 snap.  The default
matrix (class field `defaultMatrix`) maps the 128 matrix slots to keys;
`tools/extract_layout.py` turns it and the visual layout into the web app's
device description.

Behind the dongle, a write is only done about 200 ms after it was
acknowledged: until then reads return the acknowledgement (all zeros) or the
old value (measured 2026-12-25).  Wait until the profile read, which echoes its
header, is answered; a keymap read can echo its header and still carry the old
keycode.

Leave 20 ms or more between writes: of four keymap writes sent back to back the
last two were dropped, although each was acknowledged.

About 1 % of the reads are answered with 64 zeros even without a write before
them (5 of 600 on 2026-12-25).  A reply without a header that is all zeros has
to be read again before it is believed.

### Per-key magnetism arrays (`MAGNETISM_BY_ARR`)

`[cmd, sub, arrayFlag, page | keyIndex, isLast, 0, 0, chk, data…]`
(`hUe.setMultiMagnetismModes` / `getMultiMagnetismModes`).

| sub | meaning | per key | form |
|---|---|---|---|
| 0 | actuation point | u16, 0.01 mm | array |
| 1 | release point | u16, 0.01 mm | array |
| 2 / 3 | Rapid Trigger press / release sensitivity | u16, 0.01 mm | array |
| 4 | DKS start travel | u16 | array; the vendor UI uses one key per command, which this firmware (0x0315) neither stores nor reads back |
| 5 | MT hold time | u8 | one key per command |
| 6 | bottom dead zone | u16, 0.01 mm | array |
| 7 | key mode: 0 normal, 2 DKS, 3 MT, 4/5 TGL, 6 gamepad, 7 snap; bit 7 = Rapid Trigger | u8 | array |
| 8 | DKS stage flags | 4 bytes | one key per command |
| 9 | snap partner (matrix index) | u8 | one key per command |
| 252 | switch type | u8 | array |
| 254 / 255 | live travel / live value (read only) | u16 | array |

Array reads: `[229, sub, 1, page]` returns 64 raw bytes (32 u16 or 64 u8
values); u16 arrays take pages 0..3, u8 arrays pages 0..1.  Array writes:
`[101, sub, 1, page, isLast, 0, 0, chk]` + 56 bytes (28 u16 or 56 u8), pages
0..4 resp. 0..2.  The vendor UI rewrites whole pages and fills keys it has no
setting for with defaults; the web app instead reads the array, changes the
selected keys and writes back only the pages that changed.

### Advanced keys

An advanced key is its mode byte (sub 7) plus per-key parameters and, for all
but snap, the keycodes in its four keymap sub-layers.  Writes go in the
vendor UI's order: keycodes, parameters, then the mode bytes.

| mode | keycodes in sub-layers 0..3 | parameters |
|---|---|---|
| 2 DKS | up to four keys, 0 = unused | sub 4 (array): start depth, 0.01 mm (vendor UI 0.50..2.50, default 0.70); sub 8: one flags byte per key |
| 3 MT (mod-tap) | hold key, tap key, 0, 0 | sub 5: hold time, unit 10 ms, 1..100 (vendor default 20) |
| 4 TGL (held down) / 5 TGL (repeated) | key, 0, 0, 0 | none |
| 7 snap | unchanged | sub 9: matrix index of the other key |

A DKS flags byte holds 2 bits per stage of the stroke, the first stage in bits
0-1: passes the start depth, bottoms out, leaves the bottom, rises past the
start depth.  0 = nothing, 1 = tap, 2 = hold until the next stage, 3 = hold
beyond it (the next stage says how much further, so `3 3 2 0` holds from the
first stage to the last).

Snap is always written to both keys, each naming the other; resetting one key
resets its partner.  A key that leaves MT, TGL or DKS gets its default
keycode back in sub-layer 0 and zeros in 1..3.  Bit 7 of the mode byte (Rapid
Trigger) is independent of the mode and is kept.

Per-key parameter reads (`[229, sub, 0, index]`) reply with the raw data from
byte 0, without a header.

### Macros

8 KB in 32 slots of 256 bytes, shared by all profiles (the vendor UI offers 50
macros, but the memory behind the 32nd holds the custom pictures: `[139, 32, …]`
reads those).  A key plays slot `n` with the keycode
`[9, play, 2 * n, 0]`; `play` is 0 = as often as the macro says, 1 = until the
key is pressed again, 2 = while it is held.

A macro is read in pages of 64 raw bytes (no header, four pages; page 4 is the
start of the next slot) and written in pages of 56.  Reads count differently
from writes and keycodes: `[139, n]` reads at `n * 256`, `[9, play, n, 0]` plays
what is at `n * 128`, and `[11, n]` stores 256 bytes at `n * 128`, but only if
`n` is even.  So slot `n` is read as `n`, but written and played as `2 * n`.  The
keyboard collects the pages in a buffer and stores it with the last one; send
all five, or what is left of the macro written before is stored too.  Never
write `n >= 64`, that is picture memory.  (Checked on the keyboard, firmware
0x0315.)

The address a key plays was found with a different one-letter macro every 64
bytes: `[9, 0, 2, 0]` typed the one at 256.  `play` 0 with its repeat count and
`play` 2 worked, 1 was not tried.  The vendor UI writes and plays its macros 0,
1, 2, … as 0, 1, 2, …, so with this firmware every second one should be lost.

The buffer starts with the repeat count (u16 LE), followed by the events and
four zero bytes:

| event | bytes |
|---|---|
| key | `[HID usage 4..239, flags]`; the modifiers are 224..231 |
| mouse button | `[240 + n, flags]`, n = left, right, middle, 4, 5 |
| mouse move | `[249, flags, dx, dy]`, signed |
| pause | `[0, 0, u16 LE ms]` |

Bit 7 of the flags means "pressed"; the low 7 bits are the pause after the
event in ms.  If they are 0, the pause follows as u16 LE.  The vendor UI stops
at 248 bytes.  A slot that was never written reads as `FF` only.  The event
format is from the vendor code; not all of it was tried on the keyboard.

**One program at a time.** The dongle has one reply buffer.  If two programs
talk to it at once, each gets some of the other's replies.

**Lighting is shared by all profiles** (checked: a brightness set on profile 4
is read on profile 2), unlike the travel arrays and keymaps.

**Busy after writes.** After a write to 101 (travel arrays, key parameters) the
keyboard is busy for about 200 ms.  It confirms other writes meanwhile but drops
them.  A profile read is answered only when it is done, so ask for that before
the next write.

Verified read-only on the AK680 MAX over the dongle (2026-12-08): device id
2343, firmware 0x0315, profile, battery (dongle `[F7]`, 51 % on 2026-12-09), options, lighting (custom picture 1:
`87 0d 04 04 00 00 c8 c8`), sleep times, single-key keymap
and Fn reads, and the per-key arrays (actuation 0.10 mm, RT 0.01 mm, snap mode
`0x87` on W/A/S/D).  Array replies are raw data without a header.
