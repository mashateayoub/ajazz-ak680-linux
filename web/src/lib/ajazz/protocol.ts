/*
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version.
 *
 * This program is distributed in the hope that it will be useful, but WITHOUT
 * ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS
 * FOR A PARTICULAR PURPOSE. See the GNU General Public License for more
 * details.
 *
 * You should have received a copy of the GNU General Public License along with
 * this program. If not, see <https://www.gnu.org/licenses/>.
 */

/**
 * Rongyuan "keyboard3123" protocol as used by the AK680 MAX (firmware id 2343).
 *
 * Recovered from the official AJAZZ driver UI v2.1.87; the effective class
 * chain for this keyboard is Ywa > gya > Hia > xia > hUe > OM > tM > VT > OT >
 * cT > WR > ER (see docs/PROTOCOL.md for bundle offsets). Every builder here
 * returns the command bytes before checksum; the link pads them to 64 bytes.
 */

import { Checksum } from "./checksum"

export const CMD = {
  RESET: 1,
  SET_PROFILE: 4,
  SET_LEDPARAM: 7,
  SET_KBOPTION: 9,
  SET_KEYMATRIX: 10,
  SET_MACRO: 11,
  SET_USERPIC: 12,
  SET_FN: 16,
  SET_SLEEPTIME: 17,
  SET_MAGNETISM_REPORT: 27,
  SET_MAGNETISM_CAL: 28,
  SET_KEY_MAGNETISM_MODE: 29,
  SET_MAGNETISM_CALMAX: 30,
  SET_MAGNETISM_BY_ARR: 101,
  PREPARE: 0xfe,
  GET_PROFILE: 132,
  GET_LEDPARAM: 135,
  GET_KBOPTION: 137,
  GET_KEYMATRIX: 138,
  GET_MACRO: 139,
  GET_USERPIC: 140,
  GET_REV: 143,
  GET_FN: 144,
  GET_SLEEPTIME: 145,
  GET_KEY_MAGNETISM_MODE: 157,
  GET_MAGNETISM_BY_ARR: 229,
} as const

/** Sub-commands of MAGNETISM_BY_ARR (vendor enum `yp`). */
export const Sub = {
  ACTUATION: 0, // 触发行程, u16 per key, 0.01 mm
  RELEASE: 1, // 抬起行程, u16 per key, 0.01 mm
  RT_PRESS: 2, // RT触发行程, u16 per key, 0.01 mm
  RT_RELEASE: 3, // RT抬起行程, u16 per key, 0.01 mm
  DKS_START: 4, // 动态键程的起始行程, u16 per key
  MT_TIME: 5, // MT的长按时间, u8, one key per command
  DEAD_ZONE: 6, // 死区 (bottom), u16 per key, 0.01 mm
  KEY_MODE: 7, // 按键模式, u8 per key
  DKS_FLAGS: 8, // 动态键程可选标志, 4 bytes, one key per command
  SNAP_PARTNER: 9, // Snap对号, u8 matrix index, one key per command
  SWITCH_TYPE: 252, // 轴体类型, u8 per key
  LIVE_TRAVEL: 254, // 按键按压行程数值, u16 per key (read only)
  LIVE_VALUE: 255, // 按键按压动态数值, u16 per key (read only)
} as const
export type Sub = (typeof Sub)[keyof typeof Sub]

/** Number of matrix slots (keys) the firmware addresses. */
export const MATRIX_SIZE = 128
/** Keymaps: 4 profiles x 4 sub-layers ("layer: 16" in the device table). */
export const SUB_LAYERS = 4
export const NUM_PROFILES = 4

const U16_SUBS = new Set<number>([
  Sub.ACTUATION,
  Sub.RELEASE,
  Sub.RT_PRESS,
  Sub.RT_RELEASE,
  Sub.DKS_START,
  Sub.DEAD_ZONE,
  Sub.LIVE_TRAVEL,
  Sub.LIVE_VALUE,
])

// ---- key modes (Sub.KEY_MODE) ------------------------------------------------

export const KeyMode = {
  NORMAL: 0,
  DKS: 2,
  MT: 3,
  TGL_HOLD: 4,
  TGL_DOTS: 5,
  GAMEPAD: 6,
  SNAP: 7,
} as const
export type KeyMode = (typeof KeyMode)[keyof typeof KeyMode]
/**
 * Sub.SWITCH_TYPE values, as named (in English) by the official UI. The
 * keyboard doesn't detect the switch: it is set there after a swap.
 */
export const SWITCH_TYPES = [
  "Outdo",
  "Jade",
  "Magnetic Jade Pro",
  "Magnetic Jade Gaming",
  "Heavenly King",
  "Magneto",
  "Ketai",
] as const
export const switchName = (type: number) =>
  SWITCH_TYPES[type] ?? `Unknown (${type})`

/** Bit 7 of the key-mode byte enables Rapid Trigger. */
export const RAPID_TRIGGER = 0x80

// ---- keycodes ------------------------------------------------------------------

/**
 * A keycode is 4 bytes [type, b1, b2, b3]; we keep it as one big-endian u32
 * (the vendor's layout table uses the same packing, e.g. Fn = 0x0A010000).
 * type 0: keyboard, b2 = HID usage (modifiers as usages 224..231), b1 = modifier usage
 * type 1: mouse, 3: consumer (u16 LE in b2..b3), 8: profile, 9: macro,
 * 10: special (Fn = [10,1,0,0]), 13: lighting, 14: connection, 22: snap.
 */
export type Keycode = number

export const packKeycode = (b: ArrayLike<number>, at = 0): Keycode =>
  ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0

export const unpackKeycode = (k: Keycode): [number, number, number, number] => [
  (k >>> 24) & 0xff,
  (k >>> 16) & 0xff,
  (k >>> 8) & 0xff,
  k & 0xff,
]

export const hidKeycode = (usage: number, modifier = 0): Keycode =>
  packKeycode([0, modifier, usage, 0])

export const KC_NONE: Keycode = 0
export const KC_FN: Keycode = packKeycode([10, 1, 0, 0])

// ---- command builders -----------------------------------------------------------

export type Packet = {
  msg: number[]
  checksum: Checksum
  delay?: number
  /** the reply starts with an echo of the command header (msg[0]) */
  echo?: boolean
  /** polled values: a wrong zero is gone with the next poll */
  live?: boolean
}

const bit7 = (msg: number[], delay?: number): Packet => ({
  msg,
  checksum: Checksum.BIT7,
  delay,
})
/** A read whose reply echoes the command header (single-value getters). */
const echoed = (msg: number[]): Packet => ({ ...bit7(msg), echo: true })

/**
 * True if `r` may not be the reply to `p`: all zeros. A read that echoes its
 * header can't be answered like that; for others it may be the stored values.
 */
export const isStaleReply = (p: Packet, r: Uint8Array) =>
  p.echo
    ? r[0] !== p.msg[0] && r.subarray(0, 16).every((b) => b === 0)
    : r.every((b) => b === 0)

export const getFirmwareVersion = () => bit7([CMD.GET_REV])
export const decodeFirmwareVersion = (r: Uint8Array) => r[7] | (r[8] << 8)

/** [0x8F] firmware/device id; [0xFE, 0x40] first ("set next pack length" 64). */
export const prepare = (): Packet => ({
  msg: [CMD.PREPARE, 0x40],
  checksum: Checksum.NONE,
})
export const getDeviceId = () => echoed([0x8f])
export const decodeDeviceId = (r: Uint8Array) =>
  r[0] === 0x8f
    ? ((r[1] | (r[2] << 8) | (r[3] << 16) | (r[4] << 24)) & 0x7fffffff) >>> 0
    : -1

/**
 * Battery level in %. On this keyboard it comes from the 2.4 GHz dongle's
 * status reply ([F7] r[1]), as in the vendor UI; there is no per-keyboard
 * battery command (130 answers 100 regardless of charge).
 */
export type Battery = {
  level: number
  /** last known level: the keyboard is asleep, the dongle has no reading */
  stale?: boolean
}

export const getProfile = () => echoed([CMD.GET_PROFILE])
export const decodeProfile = (r: Uint8Array) => r[1]
export const setProfile = (profile: number) => bit7([CMD.SET_PROFILE, profile])

export const factoryReset = () => bit7([CMD.RESET])

/**
 * Read one key: [138, profile, index, 0, subLayer] -> keycode at reply bytes
 * 8..11, after an echo of the header. Sub-layer 0 is the normal layer, 1..3
 * hold extra keycodes of DKS/MT/TGL keys. (Verified on the AK680 MAX. The
 * vendor UI reads whole pages: [138, profile, 255, page, subLayer].)
 */
export const getKeymapKey = (
  profile: number,
  subLayer: number,
  index: number,
) => echoed([CMD.GET_KEYMATRIX, profile, index, 0, subLayer])

/** Keycode in a single-key reply (keymap and Fn layer). */
export const decodeKeyReply = (r: Uint8Array): Keycode => packKeycode(r, 8)

/** Set one key (xia.setKeyConfigSimple): [10, profile, idx, 0, 0, save, subLayer, chk, k0..k3]. */
export const setKey = (
  profile: number,
  subLayer: number,
  index: number,
  keycode: Keycode,
) =>
  bit7([
    CMD.SET_KEYMATRIX,
    profile,
    index,
    0,
    0,
    1,
    subLayer,
    0,
    ...unpackKeycode(keycode),
  ])

export const FnOs = { win: 0, mac: 1, android: 2, ios: 3 } as const
export type FnOs = keyof typeof FnOs

/** Read one Fn-layer key: [144, os, fnIndex, index] -> keycode at bytes 8..11 (verified). */
export const getFnKey = (os: FnOs, fnIndex: number, index: number) =>
  echoed([CMD.GET_FN, FnOs[os], fnIndex, index])

/** Set one Fn-layer key (xia.setFnKeyConfigSimple). */
export const setFnKey = (
  os: FnOs,
  fnIndex: number,
  index: number,
  keycode: Keycode,
) =>
  bit7([
    CMD.SET_FN,
    FnOs[os],
    fnIndex,
    index,
    0,
    0,
    0,
    0,
    ...unpackKeycode(keycode),
  ])

// ---- magnetism (per-key travel) ---------------------------------------------------

/** Pages and values per page for array reads (GET 229) and writes (SET 101). */
export const arrayGeometry = (sub: number) =>
  U16_SUBS.has(sub)
    ? { width: 2, readPages: 4, writePages: 5, perWritePage: 28 }
    : { width: 1, readPages: 2, writePages: 3, perWritePage: 56 }

/** GET 229: [229, sub, 1, page] -> 64 raw bytes (32 u16 or 64 u8 values). */
export const getArrayPage = (sub: number, page: number): Packet => ({
  ...bit7([CMD.GET_MAGNETISM_BY_ARR, sub, 1, page]),
  live: sub === Sub.LIVE_TRAVEL || sub === Sub.LIVE_VALUE,
})

export const decodeArray = (sub: number, pages: Uint8Array[]): number[] => {
  const all = concat(pages)
  const { width } = arrayGeometry(sub)
  return Array.from({ length: MATRIX_SIZE }, (_, i) =>
    width === 2 ? all[2 * i] | (all[2 * i + 1] << 8) : all[i],
  )
}

/**
 * SET 101 array write (hUe.setMultiMagnetismModes): header
 * [101, sub, 1, page, isLast, 0, 0, chk] + 56 data bytes; page p carries
 * values p*28.. (u16) or p*56.. (u8). Only `pages` are sent.
 */
export const setArrayPages = (
  sub: number,
  values: number[],
  pages?: number[],
): Packet[] => {
  if (values.length !== MATRIX_SIZE)
    throw new RangeError("need one value per matrix slot")
  const { width, writePages } = arrayGeometry(sub)
  const buf = new Uint8Array(writePages * 56)
  values.forEach((v, i) => {
    if (!Number.isInteger(v) || v < 0 || v >= (width === 2 ? 0x10000 : 0x100)) {
      throw new RangeError(`value ${v} out of range for sub ${sub}`)
    }
    if (width === 2) {
      buf[2 * i] = v & 0xff
      buf[2 * i + 1] = v >> 8
    } else buf[i] = v
  })
  const list = pages ?? [...Array(writePages).keys()]
  return list.map((p, n) =>
    bit7([
      CMD.SET_MAGNETISM_BY_ARR,
      sub,
      1,
      p,
      n === list.length - 1 ? 1 : 0,
      0,
      0,
      0,
      ...buf.subarray(p * 56, p * 56 + 56),
    ]),
  )
}

/** Pages a write must cover so that the given matrix indices are included. */
export const pagesFor = (sub: number, indices: number[]) => {
  const { perWritePage } = arrayGeometry(sub)
  return [...new Set(indices.map((i) => Math.floor(i / perWritePage)))].sort(
    (a, b) => a - b,
  )
}

/** Per-key form (subs 5, 8, 9): [cmd, sub, 0, index, isLast, 0, 0, chk, data...]. */
export const getKeyParam = (sub: number, index: number) =>
  bit7([CMD.GET_MAGNETISM_BY_ARR, sub, 0, index])
export const setKeyParam = (
  sub: number,
  index: number,
  data: number[],
  isLast = true,
) =>
  bit7([
    CMD.SET_MAGNETISM_BY_ARR,
    sub,
    0,
    index,
    isLast ? 1 : 0,
    0,
    0,
    0,
    ...data,
  ])

export type MagnetismPreset = "comfort" | "sensitive" | "gaming" | "custom"
const PRESETS: MagnetismPreset[] = ["comfort", "sensitive", "gaming", "custom"]
export type MagnetismMode = {
  preset: MagnetismPreset
  keyboardDisabled: boolean
  gamepadEnabled: boolean
}
export const getMagnetismMode = () => echoed([CMD.GET_KEY_MAGNETISM_MODE])
export const decodeMagnetismMode = (r: Uint8Array): MagnetismMode => ({
  preset: PRESETS[r[1]] ?? "comfort",
  keyboardDisabled: r[2] === 1,
  gamepadEnabled: r[3] === 1,
})
export const setMagnetismMode = (m: MagnetismMode) =>
  bit7([
    CMD.SET_KEY_MAGNETISM_MODE,
    PRESETS.indexOf(m.preset),
    m.keyboardDisabled ? 1 : 0,
    m.gamepadEnabled ? 1 : 0,
  ])

/** Calibration: rest position [28,1] .. [28,0]; full travel [30,1] .. press every key .. [30,0]. */
export const calibrateRest = (on: boolean) =>
  bit7([CMD.SET_MAGNETISM_CAL, on ? 1 : 0])
export const calibrateTravel = (on: boolean) =>
  bit7([CMD.SET_MAGNETISM_CALMAX, on ? 1 : 0])
/** [27, on]: push live key travel as vendor input reports (see events.ts). */
export const travelReports = (on: boolean) =>
  bit7([CMD.SET_MAGNETISM_REPORT, on ? 1 : 0])

// ---- lighting ---------------------------------------------------------------------

export const MAX_SPEED = 4
export const MAX_BRIGHTNESS = 4
/** Low nibble of the option byte: 7 single colour, 8 rainbow ("dazzle"). */
export const COLOR_SINGLE = 7
export const COLOR_RAINBOW = 8

export type Lighting = {
  mode: number
  brightness: number
  speed: number
  /** high nibble of the option byte: direction/variant, mode specific */
  option: number
  rainbow: boolean
  rgb: [number, number, number]
}

export const getLighting = () => echoed([CMD.GET_LEDPARAM])
export const decodeLighting = (r: Uint8Array): Lighting => ({
  mode: r[1],
  speed: MAX_SPEED - r[2],
  brightness: r[3],
  option: r[4] >> 4,
  rainbow: (r[4] & 0x0f) === COLOR_RAINBOW,
  rgb:
    r[5] === 0xfa && r[6] === 0xff && r[7] === 0xfa
      ? [255, 255, 255]
      : [r[5], r[6], r[7]],
})

/**
 * Effects the AK680 MAX offers (its layout table `gf`), with the option names
 * in high-nibble order (gya.setLightSetting). Music/screen sync (20-22) need
 * the host to stream data and are not offered.
 */
export const LIGHT_EFFECTS: {
  mode: number
  name: string
  speed: boolean
  color: boolean
  options?: string[]
}[] = [
  { mode: 0, name: "Off", speed: false, color: false },
  { mode: 1, name: "Static", speed: false, color: true },
  { mode: 2, name: "Breathing", speed: true, color: true },
  { mode: 3, name: "Neon", speed: true, color: false },
  {
    mode: 4,
    name: "Wave",
    speed: true,
    color: true,
    options: ["Right", "Left", "Down", "Up"],
  },
  { mode: 5, name: "Ripple", speed: true, color: true },
  { mode: 6, name: "Raindrop", speed: true, color: true },
  {
    mode: 7,
    name: "Snake",
    speed: true,
    color: true,
    options: ["Z", "Return"],
  },
  { mode: 8, name: "Reactive", speed: true, color: true },
  { mode: 9, name: "Converge", speed: true, color: true },
  { mode: 10, name: "Sine wave", speed: true, color: true },
  {
    mode: 11,
    name: "Kaleidoscope",
    speed: true,
    color: true,
    options: ["Out", "In"],
  },
  {
    mode: 12,
    name: "Line wave",
    speed: true,
    color: true,
    options: ["Right", "Left"],
  },
  { mode: 14, name: "Laser", speed: true, color: true },
  {
    mode: 15,
    name: "Circle wave",
    speed: true,
    color: true,
    options: ["Anticlockwise", "Clockwise"],
  },
  { mode: 16, name: "Dazzle", speed: true, color: true },
  { mode: 17, name: "Rain down", speed: true, color: true },
  { mode: 18, name: "Meteor", speed: true, color: true },
  { mode: 19, name: "Reactive off", speed: true, color: true },
  {
    mode: 13,
    name: "Custom picture",
    speed: false,
    color: false,
    options: ["1", "2", "3", "4", "5"],
  },
]
export const LIGHT_MODE_PICTURE = 13
const LIGHT_MODE_NEON = 3

/** LEDPARAM uses the BIT8 checksum and a 50 ms pre-delay (gya.setLightSetting). */
export const setLighting = (l: Lighting): Packet => {
  const white = l.rgb[0] === 255 && l.rgb[1] === 255 && l.rgb[2] === 255
  let [r, g, b] = white ? [0xfa, 0xff, 0xfa] : l.rgb
  let option =
    ((l.option & 0x0f) << 4) | (l.rainbow ? COLOR_RAINBOW : COLOR_SINGLE)
  let brightness = clamp(l.brightness, 0, MAX_BRIGHTNESS)
  if (l.mode === LIGHT_MODE_NEON) option = COLOR_SINGLE
  if (l.mode === LIGHT_MODE_PICTURE) {
    // picture number in the high nibble, fixed brightness and colour bytes
    option = (l.option & 0x0f) << 4
    brightness = MAX_BRIGHTNESS
    ;[r, g, b] = [0, 200, 200]
  }
  return {
    msg: [
      CMD.SET_LEDPARAM,
      l.mode,
      MAX_SPEED - clamp(l.speed, 0, MAX_SPEED),
      brightness,
      option,
      r,
      g,
      b,
    ],
    checksum: Checksum.BIT8,
    delay: 50,
  }
}

/**
 * What the keyboard will store for `l`: the write and the read reply share
 * their byte layout, so decoding the encoded message gives the values the
 * effect really keeps (e.g. Custom picture forces full brightness).
 */
export const normalizeLighting = (l: Lighting): Lighting =>
  decodeLighting(Uint8Array.from(setLighting(l).msg))

// ---- settings -------------------------------------------------------------------

export type SleepTimes = {
  /** seconds, 0 = never */
  bluetooth: number
  wireless: number
  bluetoothDeep: number
  wirelessDeep: number
}
export const getSleepTimes = () => echoed([CMD.GET_SLEEPTIME])
export const decodeSleepTimes = (r: Uint8Array): SleepTimes => ({
  bluetooth: r[8] | (r[9] << 8),
  wireless: r[10] | (r[11] << 8),
  bluetoothDeep: r[12] | (r[13] << 8),
  wirelessDeep: r[14] | (r[15] << 8),
})
export const setSleepTimes = (s: SleepTimes) => {
  const msg = Array(16).fill(0)
  msg[0] = CMD.SET_SLEEPTIME
  ;[s.bluetooth, s.wireless, s.bluetoothDeep, s.wirelessDeep].forEach(
    (v, i) => {
      const t = clamp(Math.round(v), 0, 64800)
      msg[8 + 2 * i] = t & 0xff
      msg[9 + 2 * i] = t >> 8
    },
  )
  return bit7(msg)
}

/** KBOPTION os byte (note: differs from the Fn command for ios/android). */
const KB_OS = ["win", "mac", "ios", "android"] as const
export type KeyboardOptions = {
  os: (typeof KB_OS)[number]
  fnIndex: number
  antiTouch: boolean
  rtStability: number
}
export const getKeyboardOptions = () => echoed([CMD.GET_KBOPTION])
export const decodeKeyboardOptions = (r: Uint8Array): KeyboardOptions => ({
  os: KB_OS[r[1]] ?? "win",
  fnIndex: r[2],
  antiTouch: r[3] !== 0,
  rtStability: r[4],
})
export const setKeyboardOptions = (o: KeyboardOptions) =>
  bit7([
    CMD.SET_KBOPTION,
    KB_OS.indexOf(o.os),
    o.fnIndex,
    o.antiTouch ? 1 : 0,
    o.rtStability,
  ])

// ---- custom pictures -----------------------------------------------------------------

export type Rgb = [number, number, number]
/** One colour per matrix slot; the last two slots have none. */
export type Picture = Rgb[]
/** Shared by all profiles; lighting option 0..4 picks the one that is shown. */
export const NUM_PICTURES = 5
export const PICTURE_KEYS = 126
const ALL_KEYS = 255
const PICTURE_BYTES = 3 * PICTURE_KEYS
const PICTURE_WRITE_PAGE = 56
export const PICTURE_READ_PAGES = Math.ceil(PICTURE_BYTES / 64)

/** GET 140: [140, picture, 255, page] -> 64 raw bytes. */
export const getPicturePage = (picture: number, page: number) =>
  bit7([CMD.GET_USERPIC, picture, ALL_KEYS, page])

export function decodePicture(pages: Uint8Array[]): Picture {
  const all = concat(pages)
  return Array.from({ length: PICTURE_KEYS }, (_, i) => [
    all[3 * i],
    all[3 * i + 1],
    all[3 * i + 2],
  ])
}

/** SET 12: [12, picture, 255, page, length, isLast, 0, chk] + colours. */
export function setPicturePages(picture: number, colors: Picture): Packet[] {
  if (colors.length !== PICTURE_KEYS)
    throw new RangeError("need one colour per key")
  const bytes = colors.flat()
  if (bytes.some((v) => !Number.isInteger(v) || v < 0 || v > 255))
    throw new RangeError("colour out of range")
  const count = Math.ceil(bytes.length / PICTURE_WRITE_PAGE)
  return Array.from({ length: count }, (_, p) => {
    const at = p * PICTURE_WRITE_PAGE
    const data = bytes.slice(at, at + PICTURE_WRITE_PAGE)
    const padding = new Array<number>(PICTURE_WRITE_PAGE - data.length).fill(0)
    return bit7([
      CMD.SET_USERPIC,
      picture,
      ALL_KEYS,
      p,
      data.length,
      p === count - 1 ? 1 : 0,
      0,
      0,
      ...data,
      ...padding,
    ])
  })
}

// ---- macros -----------------------------------------------------------------------

export const getMacroPage = (slot: number, page: number) =>
  bit7([CMD.GET_MACRO, slot, page])
export const MACRO_READ_PAGES = 4
const MACRO_WRITE_PAGE = 56
/** Enough for the 256 bytes of a slot; the keyboard ignores the rest. */
const MACRO_WRITE_PAGES = 5
/**
 * [11, 2 * slot, page, 56, isLast, 0, 0, chk] + 56 bytes. Reads count in slots
 * of 256 bytes, but writes in steps of 128, and odd steps do nothing. All
 * pages are sent: the keyboard collects them in a buffer that still holds the
 * macro written last.
 */
export const setMacroPages = (slot: number, buffer: Uint8Array): Packet[] =>
  Array.from({ length: MACRO_WRITE_PAGES }, (_, p) => {
    const at = p * MACRO_WRITE_PAGE
    const data = Array.from(buffer.subarray(at, at + MACRO_WRITE_PAGE))
    while (data.length < MACRO_WRITE_PAGE) data.push(0)
    return bit7([
      CMD.SET_MACRO,
      2 * slot,
      p,
      MACRO_WRITE_PAGE,
      p === MACRO_WRITE_PAGES - 1 ? 1 : 0,
      0,
      0,
      0,
      ...data,
    ])
  })

// ---- helpers ----------------------------------------------------------------------

export function concat(parts: Uint8Array[]) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

function clamp(v: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, v))
}
