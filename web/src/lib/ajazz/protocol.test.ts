import { describe, expect, it } from "vitest"
import { Checksum, frame } from "./checksum"
import { AjazzDevice } from "./device"
import { SerialLink, type Link } from "./link"
import * as P from "./protocol"

describe("keycodes", () => {
  it("packs like the vendor layout table (Fn = 167837696)", () => {
    expect(P.KC_FN).toBe(167837696)
    expect(P.unpackKeycode(P.KC_FN)).toEqual([10, 1, 0, 0])
    expect(P.hidKeycode(4)).toBe(0x00000400)
  })
})

describe("command layouts (from the vendor bundle)", () => {
  it("single-key keymap write: [10, profile, idx, 0, 0, save, sub, chk, k0..k3]", () => {
    const p = P.setKey(1, 0, 9, P.hidKeycode(4))
    expect(p.msg).toEqual([10, 1, 9, 0, 0, 1, 0, 0, 0, 0, 4, 0])
    expect(p.checksum).toBe(Checksum.BIT7)
  })

  it("keymap read: [138, 4 * profile + sub-layer, key]", () => {
    expect(P.getKeymapKey(2, 1, 7).msg).toEqual([138, 2, 7, 0, 1])
  })

  it("decodes single-key replies captured from the AK680 MAX", () => {
    const reply = (hex: string) =>
      Uint8Array.from(hex.split(" ").map((h) => parseInt(h, 16)))
    // [138, 0, 1] -> Esc; [138, 0, 0x41] -> Fn; [144, win, 0, 1] -> Fn+Esc = grave
    expect(P.decodeKeyReply(reply("8a 00 01 00 00 00 00 74 00 00 29 00"))).toBe(
      P.hidKeycode(0x29),
    )
    expect(P.decodeKeyReply(reply("8a 00 41 00 00 00 00 34 0a 01 00 00"))).toBe(
      P.KC_FN,
    )
    expect(P.getFnKey("win", 0, 1).msg).toEqual([144, 0, 0, 1])
    expect(P.decodeKeyReply(reply("90 00 00 01 00 00 00 6e 00 00 35 00"))).toBe(
      P.hidKeycode(0x35),
    )
  })

  it("lighting uses BIT8 with 4 - speed and the colour nibble", () => {
    const p = P.setLighting({
      mode: 4,
      brightness: 3,
      speed: 1,
      option: 2,
      rainbow: false,
      rgb: [255, 0, 16],
    })
    expect(p.msg).toEqual([7, 4, 3, 3, (2 << 4) | 7, 255, 0, 16])
    expect(p.checksum).toBe(Checksum.BIT8)
    expect(p.delay).toBe(50)
    const framed = frame(p.msg, p.checksum)
    expect(framed[8]).toBe(~p.msg.reduce((a, b) => a + b, 0) & 0xff)
  })

  it("white is sent as 0xFAFFFA and read back as white", () => {
    const p = P.setLighting({
      mode: 1,
      brightness: 4,
      speed: 0,
      option: 0,
      rainbow: false,
      rgb: [255, 255, 255],
    })
    expect(p.msg.slice(5)).toEqual([0xfa, 0xff, 0xfa])
    const r = new Uint8Array(64)
    r.set(p.msg)
    expect(P.decodeLighting(r).rgb).toEqual([255, 255, 255])
    expect(P.decodeLighting(r).speed).toBe(0)
  })

  it("sleep times are four u16 LE at bytes 8..15", () => {
    const p = P.setSleepTimes({
      bluetooth: 120,
      wireless: 300,
      bluetoothDeep: 1680,
      wirelessDeep: 0,
    })
    expect(p.msg.slice(8)).toEqual([120, 0, 44, 1, 0x90, 0x06, 0, 0])
    const r = new Uint8Array(64)
    r.set(p.msg)
    expect(P.decodeSleepTimes(r)).toEqual({
      bluetooth: 120,
      wireless: 300,
      bluetoothDeep: 1680,
      wirelessDeep: 0,
    })
  })
})

describe("magnetism arrays", () => {
  it("u16 subs: 4 read pages of 32 keys, 5 write pages of 28 keys", () => {
    expect(P.arrayGeometry(P.Sub.ACTUATION)).toMatchObject({
      width: 2,
      readPages: 4,
      writePages: 5,
    })
    expect(P.arrayGeometry(P.Sub.KEY_MODE)).toMatchObject({
      width: 1,
      readPages: 2,
      writePages: 3,
    })
    expect(P.getArrayPage(P.Sub.ACTUATION, 3).msg).toEqual([229, 0, 1, 3])
  })

  it("decodes 128 little-endian u16 values from 4 pages", () => {
    const pages = [0, 1, 2, 3].map((p) => {
      const b = new Uint8Array(64)
      for (let i = 0; i < 32; i++) {
        const v = 100 + p * 32 + i
        b[2 * i] = v & 0xff
        b[2 * i + 1] = v >> 8
      }
      return b
    })
    const values = P.decodeArray(P.Sub.ACTUATION, pages)
    expect(values).toHaveLength(128)
    expect(values[0]).toBe(100)
    expect(values[127]).toBe(227)
  })

  it("write pages carry 28 u16 each with the vendor header", () => {
    const values = Array.from({ length: 128 }, (_, i) => 200 + i)
    const packets = P.setArrayPages(P.Sub.ACTUATION, values, [1, 2])
    expect(packets).toHaveLength(2)
    expect(packets[0].msg.slice(0, 8)).toEqual([101, 0, 1, 1, 0, 0, 0, 0])
    expect(packets[1].msg.slice(0, 8)).toEqual([101, 0, 1, 2, 1, 0, 0, 0])
    // page 1 starts at key 28
    expect(packets[0].msg[8] | (packets[0].msg[9] << 8)).toBe(228)
    expect(packets[0].msg).toHaveLength(64)
  })

  it("only the pages holding changed keys are written", () => {
    expect(P.pagesFor(P.Sub.ACTUATION, [0, 27, 28, 127])).toEqual([0, 1, 4])
    expect(P.pagesFor(P.Sub.KEY_MODE, [0, 55, 56, 127])).toEqual([0, 1, 2])
  })

  it("rejects out-of-range values instead of truncating them", () => {
    const values = new Array(128).fill(0)
    values[5] = 70000
    expect(() => P.setArrayPages(P.Sub.ACTUATION, values)).toThrow(RangeError)
    values[5] = 256
    expect(() => P.setArrayPages(P.Sub.KEY_MODE, values)).toThrow(RangeError)
  })
})

/** In-memory keyboard answering the array commands. */
function fakeKeyboard() {
  const arrays = new Map<number, number[]>()
  const writes: number[][] = []
  const link: Link = {
    wireless: false,
    control: async () => {},
    async write(msg) {
      const m = Array.from(msg)
      writes.push(m)
      if (m[0] === P.CMD.SET_MAGNETISM_BY_ARR && m[2] === 1) {
        const sub = m[1]
        const { width, perWritePage } = P.arrayGeometry(sub)
        const arr = arrays.get(sub) ?? new Array(128).fill(0)
        for (let i = 0; i < perWritePage; i++) {
          const k = m[3] * perWritePage + i
          if (k < 128)
            arr[k] = width === 2 ? m[8 + 2 * i] | (m[9 + 2 * i] << 8) : m[8 + i]
        }
        arrays.set(sub, arr)
      }
    },
    async query(msg) {
      const m = Array.from(msg)
      const r = new Uint8Array(64)
      if (m[0] === P.CMD.GET_PROFILE) r[0] = m[0]
      if (m[0] === P.CMD.GET_MAGNETISM_BY_ARR) {
        const { width } = P.arrayGeometry(m[1])
        const arr = arrays.get(m[1]) ?? new Array(128).fill(0)
        const per = 64 / width
        for (let i = 0; i < per; i++) {
          const v = arr[m[3] * per + i] ?? 0
          if (width === 2) {
            r[2 * i] = v & 0xff
            r[2 * i + 1] = v >> 8
          } else r[i] = v
        }
      }
      return r
    },
  }
  return { arrays, writes, dev: new AjazzDevice(new SerialLink(link)) }
}

describe("AjazzDevice travel", () => {
  it("read-modify-write changes only the selected keys and pages", async () => {
    const { arrays, writes, dev } = fakeKeyboard()
    arrays.set(
      P.Sub.ACTUATION,
      Array.from({ length: 128 }, (_, i) => 150 + i),
    )
    const before = await dev.travel()
    expect(before[3].actuation).toBe(153)

    writes.length = 0
    await dev.setTravel([3, 40], { actuation: 120 })
    // pages 0 (key 3) and 1 (key 40) of sub 0 only
    expect(writes.map((w) => [w[1], w[3], w[4]])).toEqual([
      [0, 0, 0],
      [0, 1, 1],
    ])
    const after = await dev.travel()
    expect(after[3].actuation).toBe(120)
    expect(after[40].actuation).toBe(120)
    expect(after[4].actuation).toBe(154)
    expect(
      after.filter((t, i) => t.actuation !== before[i].actuation),
    ).toHaveLength(2)
  })

  it("skips settings whose value doesn't change", async () => {
    const { writes, dev } = fakeKeyboard()
    writes.length = 0
    await dev.setTravel([1], {
      actuation: 0,
      mode: P.KeyMode.NORMAL | P.RAPID_TRIGGER,
    })
    expect(writes.map((w) => w[1])).toEqual([P.Sub.KEY_MODE])
  })

  it("keeps changes made on the keyboard since the last read", async () => {
    const { arrays, dev } = fakeKeyboard()
    await dev.travel()
    arrays.set(P.Sub.ACTUATION, new Array(128).fill(300)) // e.g. preset changed on-board
    await dev.setTravel([0], { actuation: 100 })
    const after = await dev.travel()
    expect(after[0].actuation).toBe(100)
    expect(after[1].actuation).toBe(300)
  })
})

describe("Rapid Trigger toggle", () => {
  it("sets bit 7 and keeps each key's own mode", async () => {
    const { arrays, dev } = fakeKeyboard()
    const modes = new Array(128).fill(P.KeyMode.NORMAL)
    modes[5] = P.KeyMode.DKS
    arrays.set(P.Sub.KEY_MODE, modes)
    await dev.setRapidTrigger([4, 5], true)
    let after = await dev.travel()
    expect(after[4].mode).toBe(P.RAPID_TRIGGER)
    expect(after[5].mode).toBe(P.KeyMode.DKS | P.RAPID_TRIGGER)
    expect(after[6].mode).toBe(P.KeyMode.NORMAL)
    await dev.setRapidTrigger([5], false)
    after = await dev.travel()
    expect(after[5].mode).toBe(P.KeyMode.DKS)
  })
})

describe("lighting special cases", () => {
  it("custom picture n puts n-1 in the high nibble with fixed bytes", () => {
    const p = P.setLighting({
      mode: 13,
      brightness: 1,
      speed: 2,
      option: 2,
      rainbow: true,
      rgb: [1, 2, 3],
    })
    expect(p.msg).toEqual([7, 13, 2, 4, 0x20, 0, 200, 200])
  })
  it("neon never sets the rainbow flag", () => {
    const p = P.setLighting({
      mode: 3,
      brightness: 2,
      speed: 4,
      option: 0,
      rainbow: true,
      rgb: [0, 0, 0],
    })
    expect(p.msg[4]).toBe(7)
  })
})

describe("restoreTravel", () => {
  it("writes only the differing pages of each setting", async () => {
    const { arrays, writes, dev } = fakeKeyboard()
    arrays.set(P.Sub.ACTUATION, new Array(128).fill(200))
    const target = (await dev.travel()).map((t, i) =>
      i === 100 ? { ...t, actuation: 150, mode: 0x80 } : t,
    )
    writes.length = 0
    await dev.restoreTravel(target)
    // actuation page 3 (keys 84..111) and key-mode page 1 (keys 56..111)
    expect(writes.map((w) => [w[1], w[3]])).toEqual([
      [P.Sub.ACTUATION, 3],
      [P.Sub.KEY_MODE, 1],
    ])
    const after = await dev.travel()
    expect(after[100]).toMatchObject({ actuation: 150, mode: 0x80 })
    expect(after[99].actuation).toBe(200)
  })
})

describe("restoreTravel profile guard", () => {
  it("writes nothing if another profile is active", async () => {
    const { writes, dev } = fakeKeyboard() // fake reports profile 0
    const target = (await dev.travel()).map((t) => ({ ...t, actuation: 123 }))
    writes.length = 0
    await expect(dev.restoreTravel(target, 1)).rejects.toThrow(/profile 1/)
    expect(writes).toEqual([])
    await dev.restoreTravel(target, 0)
    expect(writes.length).toBeGreaterThan(0)
  })
})

describe("active-profile writes", () => {
  const light: P.Lighting = {
    mode: 1,
    brightness: 4,
    speed: 0,
    option: 0,
    rainbow: false,
    rgb: [255, 0, 0],
  }
  it("lighting, preset and travel write nothing when another profile is active", async () => {
    const { writes, dev } = fakeKeyboard() // fake reports profile 0
    await expect(dev.setLighting(light, 2)).rejects.toThrow(/profile 1/)
    await expect(
      dev.setMagnetismMode(
        { preset: "gaming", keyboardDisabled: false, gamepadEnabled: false },
        3,
      ),
    ).rejects.toThrow()
    await expect(dev.setTravel([1], { actuation: 50 }, 1)).rejects.toThrow()
    await expect(dev.setRapidTrigger([1], true, 1)).rejects.toThrow()
    expect(writes).toEqual([])
    await dev.setLighting(light, 0)
    expect(writes.map((w) => w[0])).toEqual([P.CMD.SET_LEDPARAM])
  })
})

describe("checked Fn writes", () => {
  it("refuse to write when the keyboard's OS mode differs", async () => {
    const { writes, dev } = fakeKeyboard() // options reply: all zeros = win, fnIndex 0
    await expect(
      dev.setFnKeyChecked({ os: "mac", fnIndex: 0 }, 1, P.hidKeycode(0x35)),
    ).rejects.toThrow(/OS mode changed/)
    expect(writes).toEqual([])
    await dev.setFnKeyChecked({ os: "win", fnIndex: 0 }, 1, P.hidKeycode(0x35))
    expect(writes[0].slice(0, 4)).toEqual([P.CMD.SET_FN, 0, 0, 1])
  })
})

describe("normalizeLighting", () => {
  it("keeps what a normal effect stores", () => {
    const l = {
      mode: 1,
      brightness: 2,
      speed: 3,
      option: 0,
      rainbow: false,
      rgb: [255, 0, 0] as [number, number, number],
    }
    expect(P.normalizeLighting(l)).toEqual(l)
  })

  it("forces full brightness and the fixed colour for Custom picture", () => {
    const n = P.normalizeLighting({
      mode: 13,
      brightness: 1,
      speed: 2,
      option: 1,
      rainbow: true,
      rgb: [255, 0, 0],
    })
    expect(n).toMatchObject({
      mode: 13,
      brightness: 4,
      option: 1,
      rainbow: false,
    })
    expect(n.rgb).toEqual([0, 200, 200])
  })
})
