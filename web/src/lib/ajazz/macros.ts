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
/** Macro buffers and the keycodes that play them (see docs/PROTOCOL.md, "Macros"). */

import { packKeycode, unpackKeycode, type Keycode } from "./protocol"

export type MacroEvent = {
  /** pause after the event, ms */
  delay: number
} & (
  | { type: "key"; usage: number; down: boolean }
  /** mouse button 0..4: left, right, middle, 4, 5 */
  | { type: "button"; button: number; down: boolean }
  | { type: "move"; dx: number; dy: number }
  /** only the delay: before the first event, or longer than one can hold */
  | { type: "pause" }
)

export type Macro = {
  /** how often a key with `MacroPlay.TIMES` plays it */
  repeat: number
  events: MacroEvent[]
}

/** How a key plays its macro. */
export const MacroPlay = {
  /** `repeat` times */
  TIMES: 0,
  /** press to start, press again to stop */
  TOGGLE: 1,
  /** while the key is held */
  HELD: 2,
} as const
export type MacroPlay = (typeof MacroPlay)[keyof typeof MacroPlay]

/**
 * Shared by all profiles: 8 KB in slots of 256 bytes. The vendor's app offers
 * 50, but behind these the keyboard keeps its custom pictures.
 */
export const MACRO_SLOTS = 32
/** Limit of the vendor UI (four pages of 64 bytes can be read back). */
export const MACRO_MAX_BYTES = 248
export const MACRO_MAX_DELAY = 0xffff

/** The slot holds something this app can't show without losing part of it. */
export class UnknownMacroError extends Error {}

const TYPE_MACRO = 9
const BUTTON_0 = 240
/** left, right, middle, 4, 5 */
const NUM_BUTTONS = 5
const MOVE = 249
/** Usages 4..239: letters up to and including the modifiers. */
const isKeyUsage = (code: number) => code >= 4 && code < BUTTON_0

/** Keycodes (like writes) count the macro memory in steps of half a slot. */
const STEPS_PER_SLOT = 2

export const macroKeycode = (index: number, play: MacroPlay): Keycode =>
  packKeycode([TYPE_MACRO, play, index * STEPS_PER_SLOT, 0])

/** The macro a keycode plays, or null if it is something else. */
export function decodeMacroKeycode(
  keycode: Keycode,
): { index: number; play: MacroPlay } | null {
  const [type, play, step, rest] = unpackKeycode(keycode)
  const index = step / STEPS_PER_SLOT
  if (
    type !== TYPE_MACRO ||
    play > 2 ||
    rest !== 0 ||
    // starts in the middle of a slot, where no macro can be stored
    !Number.isInteger(index) ||
    index >= MACRO_SLOTS
  )
    return null
  return { index, play: play as MacroPlay }
}

const s8 = (v: number) => (v << 24) >> 24

/**
 * u16 repeat count, then the events: [code, flags]. Bit 7 of the flags is
 * "down", the low bits the delay after it; 0 there means that a u16 delay
 * follows. Mouse moves are [249, flags, dx, dy], pauses [0, 0, u16 delay].
 * Four zeros end the macro.
 */
export function encodeMacro(macro: Macro): Uint8Array {
  const out = [macro.repeat & 0xff, macro.repeat >> 8]
  const range = (ok: boolean, what: string) => {
    if (!ok) throw new RangeError(`macro ${what}`)
  }
  range(macro.repeat >= 0 && macro.repeat <= 0xffff, "repeat count")
  for (const e of macro.events) {
    range(e.delay >= 0 && e.delay <= MACRO_MAX_DELAY, "delay")
    const u16 = [e.delay & 0xff, e.delay >> 8]
    if (e.type === "pause") {
      if (e.delay > 0) out.push(0, 0, ...u16)
      continue
    }
    const short = e.delay <= 127 ? e.delay : 0
    const long = short === 0 ? u16 : []
    if (e.type === "move") {
      range(s8(e.dx) === e.dx && s8(e.dy) === e.dy, "mouse move")
      out.push(MOVE, short, e.dx & 0xff, e.dy & 0xff, ...long)
      continue
    }
    const code = e.type === "key" ? e.usage : BUTTON_0 + e.button
    range(
      e.type === "key"
        ? isKeyUsage(code)
        : e.button >= 0 && e.button < NUM_BUTTONS,
      "key",
    )
    out.push(code, (e.down ? 0x80 : 0) | short, ...long)
  }
  return Uint8Array.from(out)
}

/** Bytes the macro takes; more than `MACRO_MAX_BYTES` can't be stored. */
export const macroSize = (macro: Macro) => encodeMacro(macro).length

/** Events up to the end mark; `complete` is false if there was none yet. */
function parse(buffer: Uint8Array) {
  const events: MacroEvent[] = []
  let at = 2
  const u16 = () => {
    at += 2
    return buffer[at - 2] | (buffer[at - 1] << 8)
  }
  while (at + 4 <= buffer.length) {
    const [code, flags, a, b] = buffer.subarray(at, at + 4)
    if (code === 0 && flags === 0 && a === 0 && b === 0)
      return { events, complete: true }
    // a slot that was never written is erased flash
    if (at === 2 && buffer.every((v) => v === 0xff))
      return { events, complete: true }
    at += code === MOVE ? 4 : 2
    const delay = flags & 0x7f || u16()
    if (code === MOVE)
      events.push({ type: "move", dx: s8(a), dy: s8(b), delay })
    else if (code === 0) events.push({ type: "pause", delay })
    else {
      const down = (flags & 0x80) !== 0
      if (isKeyUsage(code))
        events.push({ type: "key", usage: code, down, delay })
      else if (code >= BUTTON_0 && code < BUTTON_0 + NUM_BUTTONS)
        events.push({ type: "button", button: code - BUTTON_0, down, delay })
      // never show (and write back) a macro without something it does
      else throw new UnknownMacroError(`unknown macro event ${code}`)
    }
  }
  return { events, complete: false }
}

/** Null if the slot is empty. Throws on codes this app doesn't know. */
export function decodeMacro(buffer: Uint8Array): Macro | null {
  const { events } = parse(buffer)
  return events.length === 0
    ? null
    : { repeat: buffer[0] | (buffer[1] << 8), events }
}

/** The end of the macro is in what was read so far. */
export function macroIsComplete(buffer: Uint8Array): boolean {
  try {
    return parse(buffer).complete
  } catch {
    return false
  }
}
