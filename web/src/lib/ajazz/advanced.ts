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
  /** Dynamic Keystroke: up to four keys, each at its own stages of the stroke. */
  | { type: "dks"; start: number; bindings: DksBinding[] }
  /** A mode this app only shows (made in the official app). */
  | { type: "other"; mode: number }

/**
 * What a DKS binding does at each stage of the stroke: the key passes the
 * start depth, bottoms out, leaves the bottom, passes the start depth again.
 */
export type DksStages = [number, number, number, number]
export type DksBinding = { keycode: Keycode; stages: DksStages }

/** Values of a stage, 2 bits each in one flags byte per binding. */
export const DksAction = {
  NONE: 0,
  /** press and release at once */
  TAP: 1,
  /** hold until the next stage */
  HOLD: 2,
  /** hold beyond the next stage, which says how much further */
  HOLD_ON: 3,
} as const

export const DKS_BINDINGS = 4
export const DKS_STAGES = 4
/** Start depth in 0.01 mm: the range and default of the vendor UI. */
export const DKS_START = { min: 50, max: 250, step: 1, default: 70 }

export const packStages = (s: readonly number[]) =>
  s.reduce((byte, v, i) => byte | ((v & 3) << (2 * i)), 0)
export const unpackStages = (byte: number) =>
  [0, 1, 2, 3].map((i) => (byte >> (2 * i)) & 3) as DksStages

/** The key is held from stage `i` to the next one. */
export const holdsAfter = (s: DksStages, i: number) =>
  i >= 0 && i < DKS_STAGES - 1 && s[i] >= DksAction.HOLD

/** Hold, or no longer hold, between stage `i` and the next one. */
export function toggleHold(s: DksStages, i: number): DksStages {
  const out: DksStages = [...s]
  const on = !holdsAfter(s, i)
  if (on) out[i] = holdsAfter(s, i + 1) ? DksAction.HOLD_ON : DksAction.HOLD
  else out[i] = DksAction.NONE
  // a hold that ran into this one now goes through, or ends here
  if (holdsAfter(s, i - 1)) out[i - 1] = on ? DksAction.HOLD_ON : DksAction.HOLD
  return out
}

/** Tap at stage `i`, or not. No effect where a hold starts. */
export function toggleTap(s: DksStages, i: number): DksStages {
  if (holdsAfter(s, i)) return s
  const out: DksStages = [...s]
  out[i] = s[i] === DksAction.TAP ? DksAction.NONE : DksAction.TAP
  return out
}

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
  /** start depth of a DKS key, 0.01 mm */
  start: () => Promise<number>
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
    case KeyMode.DKS: {
      const start = await read.start()
      const flags = await read.param(Sub.DKS_FLAGS)
      const bindings: DksBinding[] = []
      for (let i = 0; i < DKS_BINDINGS; i++)
        bindings.push({
          keycode: await read.keycode(i),
          stages: unpackStages(flags[i]),
        })
      return { type: "dks", start, bindings }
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
  /** start depth of a DKS key, 0.01 mm */
  start?: number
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
    case "dks": {
      const { start, bindings } = next
      if (!Number.isInteger(start) || start < 0 || start > 0xffff)
        throw new RangeError("DKS start depth")
      if (bindings.length > DKS_BINDINGS) throw new RangeError("DKS bindings")
      return {
        mode: KeyMode.DKS,
        start,
        keycodes: layers(...bindings.map((b) => b.keycode)),
        params: [
          [
            Sub.DKS_FLAGS,
            Array.from({ length: DKS_BINDINGS }, (_, i) =>
              packStages(bindings[i]?.stages ?? []),
            ),
          ],
        ],
      }
    }
    case "other":
      throw new Error("this key mode can only be made in the official app")
  }
}
