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
import { describe, expect, it } from "vitest"
import { AjazzDevice } from "./device"
import { SerialLink, type Link } from "./link"
import {
  decodeMacro,
  decodeMacroKeycode,
  encodeMacro,
  MACRO_MAX_BYTES,
  macroIsComplete,
  macroKeycode,
  MacroPlay,
  UnknownMacroError,
  type Macro,
  type MacroEvent,
} from "./macros"
import { hidKeycode, setMacroPages } from "./protocol"

const key = (usage: number, down: boolean, delay: number): MacroEvent => ({
  type: "key",
  usage,
  down,
  delay,
})
const ended = (bytes: Uint8Array) => Uint8Array.from([...bytes, 0, 0, 0, 0])

const EVERYTHING: Macro = {
  repeat: 300,
  events: [
    { type: "pause", delay: 1000 },
    key(4, true, 0),
    key(4, false, 127),
    key(0xe1, true, 128),
    { type: "button", button: 4, down: true, delay: 5 },
    { type: "button", button: 4, down: false, delay: 0xffff },
    { type: "move", dx: -127, dy: 5, delay: 3 },
    { type: "move", dx: 0, dy: 0, delay: 500 },
    key(0xe1, false, 0),
  ],
}

describe("macro keycodes", () => {
  it("name the slot and how it is played", () => {
    // two steps of 128 bytes per slot: [9, 0, 2, 0] played the macro at 256
    expect(macroKeycode(1, MacroPlay.TIMES)).toBe(0x09000200)
    expect(macroKeycode(3, MacroPlay.HELD)).toBe(0x09020600)
    expect(decodeMacroKeycode(0x09020600)).toEqual({ index: 3, play: 2 })
    expect(decodeMacroKeycode(macroKeycode(31, MacroPlay.TOGGLE))).toEqual({
      index: 31,
      play: 1,
    })
  })

  it("are told apart from everything else", () => {
    expect(decodeMacroKeycode(hidKeycode(4))).toBeNull()
    expect(decodeMacroKeycode(0x09030200)).toBeNull()
    // behind the last slot, and in the middle of one
    expect(decodeMacroKeycode(0x09004000)).toBeNull()
    expect(decodeMacroKeycode(0x09000300)).toBeNull()
  })
})

describe("macro buffers", () => {
  it("put short delays into the flags and long ones behind them", () => {
    expect([
      ...encodeMacro({
        repeat: 2,
        events: [key(4, true, 20), key(4, false, 300)],
      }),
    ]).toEqual([2, 0, 4, 0x94, 4, 0, 0x2c, 1])
  })

  it("survive a round trip", () => {
    expect(decodeMacro(ended(encodeMacro(EVERYTHING)))).toEqual(EVERYTHING)
  })

  it("keep the longest mouse moves", () => {
    const far: Macro = {
      repeat: 1,
      events: [{ type: "move", dx: -128, dy: 127, delay: 10 }],
    }
    expect(decodeMacro(ended(encodeMacro(far)))).toEqual(far)
  })

  it("are empty without events", () => {
    expect(decodeMacro(new Uint8Array(64))).toBeNull()
    // never written
    expect(decodeMacro(new Uint8Array(64).fill(0xff))).toBeNull()
    expect(macroIsComplete(new Uint8Array(64).fill(0xff))).toBe(true)
  })

  it("are complete once the end mark was read", () => {
    const bytes = encodeMacro(EVERYTHING)
    expect(macroIsComplete(bytes)).toBe(false)
    expect(macroIsComplete(ended(bytes))).toBe(true)
  })

  it("refuse events they can't hold", () => {
    const bad = (event: MacroEvent) => () =>
      encodeMacro({ repeat: 1, events: [event] })
    expect(bad(key(3, true, 1))).toThrow(RangeError)
    expect(bad(key(4, true, 0x10000))).toThrow(RangeError)
    expect(bad({ type: "move", dx: 128, dy: 0, delay: 1 })).toThrow(RangeError)
    expect(bad({ type: "button", button: 5, down: true, delay: 1 })).toThrow(
      RangeError,
    )
  })

  it("aren't shown if they do something this app doesn't know", () => {
    expect(() =>
      decodeMacro(ended(Uint8Array.from([1, 0, 0xfb, 0x85]))),
    ).toThrow(UnknownMacroError)
  })
})

/**
 * Keeps macros as the keyboard does: pages are collected in one buffer, and the
 * last one stores it at 128 times the index, if that is the start of a slot.
 */
class MacroLink implements Link {
  readonly wireless = false
  memory = new Uint8Array(32 * 256).fill(0xff)
  buffer = new Uint8Array(256).fill(0x55)
  reads = 0
  async control() {}
  async write(msg: ArrayLike<number>) {
    const m = Array.from(msg)
    expect(m[0]).toBe(11)
    const at = m[2] * 56
    this.buffer.set(m.slice(8, 8 + m[3]).slice(0, 256 - at), at)
    if (m[4] === 1 && m[1] % 2 === 0) this.memory.set(this.buffer, m[1] * 128)
  }
  async query(msg: ArrayLike<number>) {
    // the wait for the end of a write asks for the profile
    if (msg[0] !== 139)
      return Uint8Array.from([msg[0], ...new Array(63).fill(0)])
    this.reads++
    const at = msg[1] * 256 + msg[2] * 64
    return this.memory.slice(at, at + 64)
  }
}

describe("macros on the keyboard", () => {
  const setup = () => {
    const link = new MacroLink()
    return { link, device: new AjazzDevice(new SerialLink(link)) }
  }

  it("are read only up to their end", async () => {
    const { link, device } = setup()
    await device.setMacro(0, EVERYTHING)
    expect(await device.macro(0)).toEqual(EVERYTHING)
    expect(link.reads).toBe(1)
  })

  it("leave nothing of a longer one before", async () => {
    const { device } = setup()
    const long: Macro = {
      repeat: 1,
      events: Array.from({ length: 123 }, (_, i) => key(4, i % 2 === 0, 1)),
    }
    expect(encodeMacro(long).length).toBe(MACRO_MAX_BYTES)
    await device.setMacro(0, long)
    expect(await device.macro(0)).toEqual(long)
    const short: Macro = { repeat: 1, events: [key(5, true, 1)] }
    await device.setMacro(0, short)
    expect(await device.macro(0)).toEqual(short)
    await device.setMacro(0, null)
    expect(await device.macro(0)).toBeNull()
  })

  it("aren't written if they don't fit", async () => {
    const { device } = setup()
    const events = Array.from({ length: 124 }, () => key(4, true, 1))
    await expect(device.setMacro(0, { repeat: 1, events })).rejects.toThrow(
      "too long",
    )
    await expect(device.setMacro(32, null)).rejects.toThrow(RangeError)
  })

  it("don't touch each other", async () => {
    const { device } = setup()
    const macro = (usage: number): Macro => ({
      repeat: 1,
      events: [key(usage, true, 1)],
    })
    for (const slot of [31, 0, 2, 1])
      await device.setMacro(slot, macro(4 + slot))
    for (const slot of [0, 1, 2, 31])
      expect(await device.macro(slot)).toEqual(macro(4 + slot))
    expect(await device.macro(3)).toBeNull()
  })

  it("send every page, and mark only the last as the last", () => {
    const flags = setMacroPages(7, new Uint8Array(100)).map((p) => [
      p.msg[1],
      p.msg[2],
      p.msg[4],
    ])
    expect(flags).toEqual([
      [14, 0, 0],
      [14, 1, 0],
      [14, 2, 0],
      [14, 3, 0],
      [14, 4, 1],
    ])
  })
})
