import type { KeyTravel } from "$lib/ajazz/device"
import { RAPID_TRIGGER } from "$lib/ajazz/protocol"
import { describe, expect, it } from "vitest"
import {
  describeKeymap,
  describeLighting,
  describeTravel,
  keyList,
  keymapWrites,
  mergeLighting,
  mergeTravel,
  travelWrites,
} from "./changes"
import { sameValue } from "./staged.svelte"

const key = (patch: Partial<KeyTravel> = {}): KeyTravel => ({
  actuation: 120,
  release: 120,
  rtPress: 10,
  rtRelease: 10,
  deadZone: 0,
  mode: 0,
  ...patch,
})
const names = ["W", "A", "S", "D", "Q", "E", "R", "F"]
const name = (k: number) => names[k] ?? `key ${k}`

describe("travelWrites", () => {
  it("writes nothing when nothing changed", () => {
    const base = [key(), key()]
    expect(
      travelWrites(
        base,
        base.map((t) => ({ ...t })),
      ),
    ).toEqual([])
  })

  it("groups keys that get the same value into one write", () => {
    const base = [key(), key(), key(), key()]
    const next = [
      key({ actuation: 30 }),
      key({ actuation: 30 }),
      key({ actuation: 50 }),
      key(),
    ]
    expect(travelWrites(base, next)).toEqual([
      { kind: "value", field: "actuation", value: 30, keys: [0, 1] },
      { kind: "value", field: "actuation", value: 50, keys: [2] },
    ])
  })

  it("writes Rapid Trigger toggles separately from values", () => {
    const base = [key(), key({ mode: RAPID_TRIGGER })]
    const next = [key({ mode: RAPID_TRIGGER }), key()]
    expect(travelWrites(base, next)).toEqual([
      { kind: "rapidTrigger", enabled: true, keys: [0] },
      { kind: "rapidTrigger", enabled: false, keys: [1] },
    ])
  })
})

describe("describeTravel", () => {
  it("lists each old → new value with its keys", () => {
    const base = [key({ actuation: 10 }), key({ actuation: 10 }), key()]
    const next = [key({ actuation: 30 }), key({ actuation: 30 }), key()]
    expect(describeTravel(base, next, name)).toEqual([
      "Actuation · W, A: 0.10 → 0.30 mm",
    ])
  })

  it("shortens long key lists", () => {
    expect(keyList([0, 1, 2, 3, 4, 5, 6, 7], name)).toBe(
      "W, A, S, D, Q, E +2 more",
    )
  })
})

describe("keymap", () => {
  it("diffs both layers", () => {
    const base = [
      [4, 5],
      [6, 7],
    ]
    const next = [
      [4, 9],
      [8, 7],
    ]
    expect(keymapWrites(base, next)).toEqual([
      { layer: 0, key: 1, keycode: 9 },
      { layer: 1, key: 0, keycode: 8 },
    ])
    expect(describeKeymap(base, next, name, (k) => `K${k}`)).toEqual([
      "Base · A: K5 → K9",
      "Fn · W: K6 → K8",
    ])
  })
})

describe("describeLighting", () => {
  it("names effects and colours", () => {
    const base = {
      mode: 1,
      brightness: 4,
      speed: 2,
      option: 0,
      rainbow: false,
      rgb: [255, 0, 0] as [number, number, number],
    }
    expect(
      describeLighting(base, { ...base, mode: 2, rgb: [0, 96, 255] }),
    ).toEqual(["Effect: Static → Breathing", "Colour: #FF0000 → #0060FF"])
  })
})

describe("merges", () => {
  it("merges only the Rapid Trigger bit of the mode byte", () => {
    const base = [key({ mode: 2 })]
    const next = [key({ mode: 2 | RAPID_TRIGGER })]
    // the key's own mode changed on the keyboard meanwhile
    const fresh = [key({ mode: 3 })]
    expect(mergeTravel(base, fresh, next)[0].mode).toBe(3 | RAPID_TRIGGER)
    expect(mergeTravel(base, [key({ mode: 3 })], base)[0].mode).toBe(3)
  })

  it("treats the colour as one value", () => {
    const l = {
      mode: 1,
      brightness: 4,
      speed: 2,
      option: 0,
      rainbow: false,
      rgb: [255, 0, 0] as [number, number, number],
    }
    const blue = { ...l, rgb: [0, 0, 255] as [number, number, number] }
    const green = { ...l, rgb: [0, 255, 0] as [number, number, number] }
    expect(mergeLighting(l, green, blue).rgb).toEqual([0, 0, 255])
    expect(mergeLighting(l, green, { ...l, brightness: 2 })).toEqual({
      ...green,
      brightness: 2,
    })
  })

  it("keeps the option with the effect it was chosen for", () => {
    const l = {
      mode: 1,
      brightness: 4,
      speed: 2,
      option: 0,
      rainbow: false,
      rgb: [255, 0, 0] as [number, number, number],
    }
    // option staged for effect 1, but the keyboard switched to effect 2
    const merged = mergeLighting(
      l,
      { ...l, mode: 2, option: 1 },
      { ...l, option: 3 },
    )
    expect(merged).toMatchObject({ mode: 2, option: 1 })
    // effect and option staged together go together
    expect(
      mergeLighting(l, { ...l, option: 1 }, { ...l, mode: 3, option: 0 }),
    ).toMatchObject({ mode: 3, option: 0 })
  })

  it("compares values regardless of property order", () => {
    expect(sameValue({ a: 1, b: 2 }, { b: 2, a: 1 })).toBe(true)
    expect(sameValue([{ a: 1 }], [{ a: 2 }])).toBe(false)
  })
})
