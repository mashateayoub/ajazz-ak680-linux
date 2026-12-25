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
 * Advanced key modes: how one key's settings map to its key-mode byte, its
 * per-key parameters and its four keymap sub-layers (see docs/PROTOCOL.md,
 * "Advanced keys").
 */

import {
  KC_NONE,
  KeyMode,
  RAPID_TRIGGER,
  Sub,
  SUB_LAYERS,
  type Keycode,
} from "./protocol"

export type AdvancedKey =
  /** Snap Tap (SOCD): of two keys held, only the last one pressed counts. */
  | { type: "snap"; partner: number }
  /** One key when tapped, another when held longer than `time` ms. */
  | { type: "modTap"; tap: Keycode; hold: Keycode; time: number }
  /** Press to start, press again to stop: held down, or typed repeatedly. */
  | { type: "toggle"; keycode: Keycode; repeat: boolean }
  /** A mode this app only shows (made in the official app). */
  | { type: "other"; mode: number }

/** One entry per matrix slot; null = a normal key. */
export type AdvancedKeys = (AdvancedKey | null)[]

/** Hold time of a mod-tap key, stored in steps of 10 ms. */
export const MOD_TAP_TIME = { min: 10, max: 1000, step: 10, default: 200 }

/** The key-mode byte without its Rapid Trigger bit. */
export const baseMode = (mode: number) => mode & ~RAPID_TRIGGER & 0xff

/** The mode keeps its keycodes in the keymap, sub-layers 0..3. */
export const usesSubLayers = (mode: number) =>
  baseMode(mode) !== KeyMode.NORMAL && baseMode(mode) !== KeyMode.SNAP

/** What has to be read, besides the mode byte, to decode a key. */
export type AdvancedKeyReader = {
  keycode: (subLayer: number) => Promise<Keycode>
  param: (sub: number) => Promise<Uint8Array>
}

export async function decodeAdvancedKey(
  mode: number,
  read: AdvancedKeyReader,
): Promise<AdvancedKey | null> {
  const base = baseMode(mode)
  switch (base) {
    case KeyMode.NORMAL:
      return null
    case KeyMode.SNAP:
      return { type: "snap", partner: (await read.param(Sub.SNAP_PARTNER))[0] }
    case KeyMode.MT:
      return {
        type: "modTap",
        hold: await read.keycode(0),
        tap: await read.keycode(1),
        time: (await read.param(Sub.MT_TIME))[0] * 10,
      }
    case KeyMode.TGL_HOLD:
    case KeyMode.TGL_DOTS:
      return {
        type: "toggle",
        keycode: await read.keycode(0),
        repeat: base === KeyMode.TGL_DOTS,
      }
    default:
      return { type: "other", mode: base }
  }
}

export type EncodedAdvancedKey = {
  /** key mode without the Rapid Trigger bit */
  mode: number
  /** sub-layers 0..3; undefined = leave the keymap alone */
  keycodes?: Keycode[]
  /** [sub, data] per-key parameters */
  params: [sub: number, data: number[]][]
}

/**
 * What to write for a key. `was` is the mode byte it has now: a key that
 * leaves a mode with its own keycodes gets `defaultKeycode` back.
 */
export function encodeAdvancedKey(
  next: AdvancedKey | null,
  was: number,
  defaultKeycode: Keycode,
): EncodedAdvancedKey {
  const layers = (...k: Keycode[]) =>
    Array.from({ length: SUB_LAYERS }, (_, i) => k[i] ?? KC_NONE)
  const reset = usesSubLayers(was) ? layers(defaultKeycode) : undefined
  if (next === null)
    return { mode: KeyMode.NORMAL, keycodes: reset, params: [] }
  switch (next.type) {
    case "snap":
      return {
        mode: KeyMode.SNAP,
        keycodes: reset,
        params: [[Sub.SNAP_PARTNER, [next.partner]]],
      }
    case "modTap": {
      const time = Math.round(next.time / 10)
      if (time < 1 || time > 100) throw new RangeError("mod-tap hold time")
      return {
        mode: KeyMode.MT,
        keycodes: layers(next.hold, next.tap),
        params: [[Sub.MT_TIME, [time]]],
      }
    }
    case "toggle":
      return {
        mode: next.repeat ? KeyMode.TGL_DOTS : KeyMode.TGL_HOLD,
        keycodes: layers(next.keycode),
        params: [],
      }
    case "other":
      throw new Error("this key mode can only be made in the official app")
  }
}
