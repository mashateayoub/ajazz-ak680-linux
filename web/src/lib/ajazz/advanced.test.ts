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
import {
  decodeAdvancedKey,
  DksAction,
  encodeAdvancedKey,
  packStages,
  toggleHold,
  toggleTap,
  unpackStages,
  type AdvancedKey,
  type DksStages,
} from "./advanced"
import { AjazzDevice } from "./device"
import { SerialLink, type Link } from "./link"
import {
  CMD,
  hidKeycode,
  KC_NONE,
  KeyMode,
  MATRIX_SIZE,
  packKeycode,
  RAPID_TRIGGER,
  Sub,
  unpackKeycode,
} from "./protocol"

const A = hidKeycode(4)
const D = hidKeycode(7)
const Q = hidKeycode(20)
const LSHIFT = hidKeycode(225)

/** Stores what the commands write, like the keyboard. */
class FakeKeyboard implements Link {
  readonly wireless = false
  profile = 0
  modes = new Array<number>(MATRIX_SIZE).fill(0)
  /** u16 LE per key */
  starts = Array.from({ length: MATRIX_SIZE }, () => [50, 0]).flat()
  /** `sub:key` -> data */
  params: Record<string, number[]> = {}
  /** `slot:key` -> keycode */
  keymap: Record<string, number> = {}
  writes: number[][] = []

  async control() {}
  async write(m: number[]) {
    this.writes.push(m)
    if (m[0] === CMD.SET_KEYMATRIX)
      this.keymap[`${m[1] * 4 + m[6]}:${m[2]}`] = packKeycode(m, 8)
    else if (m[0] === CMD.SET_MAGNETISM_BY_ARR && m[2] === 0)
      this.params[`${m[1]}:${m[3]}`] = m.slice(8)
    else if (m[0] === CMD.SET_MAGNETISM_BY_ARR && m[1] === Sub.KEY_MODE)
      m.slice(8).forEach((v, i) => {
        if (m[3] * 56 + i < MATRIX_SIZE) this.modes[m[3] * 56 + i] = v
      })
    else if (m[0] === CMD.SET_MAGNETISM_BY_ARR && m[1] === Sub.DKS_START)
      this.starts.splice(m[3] * 56, 56, ...m.slice(8, 8 + 56))
    else throw new Error(`unexpected write ${m}`)
  }
  async query(m: number[]) {
    const r = new Uint8Array(64)
    if (m[0] === CMD.GET_PROFILE) r.set([m[0], this.profile])
    else if (m[0] === CMD.GET_KEYMATRIX) {
      r.set(m)
      r.set(
        unpackKeycode(this.keymap[`${m[1] * 4 + m[4]}:${m[2]}`] ?? KC_NONE),
        8,
      )
    } else if (m[2] === 0) r.set(this.params[`${m[1]}:${m[3]}`] ?? [])
    else if (m[1] === Sub.DKS_START)
      r.set(this.starts.slice(m[3] * 64, m[3] * 64 + 64))
    else r.set(this.modes.slice(m[3] * 64, m[3] * 64 + 64))
    return r
  }
}

const setup = () => {
  const kb = new FakeKeyboard()
  const device = new AjazzDevice(new SerialLink(kb))
  const defaults = new Array<number>(MATRIX_SIZE).fill(KC_NONE)
  defaults[8] = Q
  defaults[9] = A
  defaults[21] = D
  return { kb, device, defaults }
}
const pair = [
  { key: 9, next: { type: "snap", partner: 21 } as AdvancedKey },
  { key: 21, next: { type: "snap", partner: 9 } as AdvancedKey },
]

describe("encodeAdvancedKey", () => {
  it("puts the hold key in sub-layer 0 and the tap key in 1", () => {
    expect(
      encodeAdvancedKey(
        { type: "modTap", tap: Q, hold: LSHIFT, time: 200 },
        KeyMode.NORMAL,
        Q,
      ),
    ).toEqual({
      mode: KeyMode.MT,
      keycodes: [LSHIFT, Q, KC_NONE, KC_NONE],
      params: [[Sub.MT_TIME, [20]]],
    })
  })

  it("leaves the keymap alone for Snap Tap", () => {
    expect(
      encodeAdvancedKey({ type: "snap", partner: 21 }, KeyMode.NORMAL, A),
    ).toEqual({
      mode: KeyMode.SNAP,
      keycodes: undefined,
      params: [[Sub.SNAP_PARTNER, [21]]],
    })
    expect(
      encodeAdvancedKey(null, KeyMode.SNAP | RAPID_TRIGGER, A).keycodes,
    ).toBeUndefined()
  })

  it("restores the default key when a mode with own keycodes ends", () => {
    expect(encodeAdvancedKey(null, KeyMode.MT, Q)).toEqual({
      mode: KeyMode.NORMAL,
      keycodes: [Q, KC_NONE, KC_NONE, KC_NONE],
      params: [],
    })
  })

  it("rejects hold times the keyboard can't store", () => {
    const at = (time: number) => () =>
      encodeAdvancedKey({ type: "modTap", tap: Q, hold: A, time }, 0, Q)
    expect(at(0)).toThrow(RangeError)
    expect(at(1010)).toThrow(RangeError)
    expect(at(1000)).not.toThrow()
  })
})

describe("decodeAdvancedKey", () => {
  it("ignores the Rapid Trigger bit and shows unknown modes as such", async () => {
    const read = {
      keycode: async () => Q,
      param: async () => new Uint8Array([21]),
      start: async () => 50,
    }
    expect(await decodeAdvancedKey(RAPID_TRIGGER, read)).toBeNull()
    expect(await decodeAdvancedKey(0x87, read)).toEqual({
      type: "snap",
      partner: 21,
    })
    expect(await decodeAdvancedKey(KeyMode.GAMEPAD, read)).toEqual({
      type: "other",
      mode: KeyMode.GAMEPAD,
    })
  })
})

describe("DKS stages", () => {
  const { TAP, HOLD, HOLD_ON } = DksAction

  it("packs two bits per stage, the first stage lowest", () => {
    expect(packStages([TAP, 0, 0, 0])).toBe(0x01)
    expect(packStages([HOLD_ON, HOLD, 0, TAP])).toBe(0b01_00_10_11)
    expect(unpackStages(0b01_00_10_11)).toEqual([HOLD_ON, HOLD, 0, TAP])
  })

  it("joins and splits holds", () => {
    let s: DksStages = [0, 0, 0, 0]
    s = toggleHold(s, 0)
    expect(s).toEqual([HOLD, 0, 0, 0])
    s = toggleHold(s, 2)
    expect(s).toEqual([HOLD, 0, HOLD, 0])
    s = toggleHold(s, 1) // now one hold over the whole stroke
    expect(s).toEqual([HOLD_ON, HOLD_ON, HOLD, 0])
    s = toggleHold(s, 1)
    expect(s).toEqual([HOLD, 0, HOLD, 0])
    s = toggleHold(s, 0)
    expect(s).toEqual([0, 0, HOLD, 0])
  })

  it("taps only where no hold starts", () => {
    expect(toggleTap([HOLD, 0, 0, 0], 0)).toEqual([HOLD, 0, 0, 0])
    expect(toggleTap([HOLD, 0, 0, 0], 3)).toEqual([HOLD, 0, 0, TAP])
    expect(toggleTap([TAP, 0, 0, 0], 0)).toEqual([0, 0, 0, 0])
  })
})

describe("AjazzDevice advanced keys", () => {
  it("reads back every mode it writes, and only on the given profile", async () => {
    const { kb, device, defaults } = setup()
    kb.profile = 2
    const modTap: AdvancedKey = {
      type: "modTap",
      tap: Q,
      hold: LSHIFT,
      time: 250,
    }
    const toggle: AdvancedKey = { type: "toggle", keycode: D, repeat: true }
    await device.setAdvancedKeys(
      2,
      [...pair, { key: 8, next: modTap }, { key: 30, next: toggle }],
      defaults,
    )
    const read = await device.advancedKeys(2, [8, 9, 21, 30, 31])
    expect(read[8]).toEqual(modTap)
    expect(read[9]).toEqual(pair[0].next)
    expect(read[21]).toEqual(pair[1].next)
    expect(read[30]).toEqual(toggle)
    expect(read[31]).toBeNull()
    expect(kb.keymap["8:8"]).toBe(LSHIFT) // profile 3, sub-layer 0
  })

  it("reads back a DKS key, and clears its keys afterwards", async () => {
    const { kb, device, defaults } = setup()
    const dks: AdvancedKey = {
      type: "dks",
      start: 257, // needs both bytes
      bindings: [
        { keycode: Q, stages: [3, 3, 2, 0] },
        { keycode: LSHIFT, stages: [0, 1, 0, 0] },
        { keycode: KC_NONE, stages: [0, 0, 0, 0] },
        { keycode: A, stages: [0, 0, 0, 1] },
      ],
    }
    await device.setAdvancedKeys(0, [{ key: 8, next: dks }], defaults)
    expect(kb.modes[8]).toBe(KeyMode.DKS)
    expect((await device.advancedKeys(0, [8]))[8]).toEqual(dks)
    expect(kb.starts.slice(14, 20)).toEqual([50, 0, 1, 1, 50, 0])
    await device.setAdvancedKeys(0, [{ key: 8, next: null }], defaults)
    expect([0, 1, 2, 3].map((s) => kb.keymap[`${s}:8`])).toEqual([
      Q,
      KC_NONE,
      KC_NONE,
      KC_NONE,
    ])
  })

  it("keeps Rapid Trigger and the other keys", async () => {
    const { kb, device, defaults } = setup()
    kb.modes[9] = RAPID_TRIGGER
    kb.modes[14] = 0x87
    await device.setAdvancedKeys(0, pair, defaults)
    expect(kb.modes[9]).toBe(0x87)
    expect(kb.modes[14]).toBe(0x87)
    expect(kb.modes[21]).toBe(KeyMode.SNAP)
  })

  it("writes the modes last", async () => {
    const { kb, device, defaults } = setup()
    await device.setAdvancedKeys(0, pair, defaults)
    expect(kb.writes.map((m) => m[1])).toEqual([
      Sub.SNAP_PARTNER,
      Sub.SNAP_PARTNER,
      Sub.KEY_MODE,
    ])
  })

  it("breaks up the whole pair when one key leaves it", async () => {
    const { kb, device, defaults } = setup()
    await device.setAdvancedKeys(0, pair, defaults)
    await device.setAdvancedKeys(0, [{ key: 9, next: null }], defaults)
    expect(kb.modes[9]).toBe(0)
    expect(kb.modes[21]).toBe(0)
  })

  it("writes nothing on another profile", async () => {
    const { kb, device, defaults } = setup()
    kb.profile = 1
    await expect(device.setAdvancedKeys(0, pair, defaults)).rejects.toThrow(
      "profile 2",
    )
    await expect(device.advancedKeys(0, [9])).rejects.toThrow("profile 2")
    expect(kb.writes).toEqual([])
  })
})
