import { describe, expect, it } from "vitest"
import { AjazzDevice, batteryFromStatus } from "./device"
import { SerialLink, type DongleStatus, type Link } from "./link"
import { getLighting, isStaleReply } from "./protocol"

const status = (
  keyboardBattery: number,
  keyboardOnline = true,
): DongleStatus => ({
  keyboardBattery,
  keyboardOnline,
  keyboardPresent: true,
  replyReady: false,
})

describe("batteryFromStatus", () => {
  it("uses the dongle level while the keyboard is online", () => {
    expect(batteryFromStatus(status(49), null)).toEqual({ level: 49 })
  })

  it("keeps the last level while the keyboard sleeps", () => {
    expect(batteryFromStatus(status(0, false), 49)).toEqual({
      level: 49,
      stale: true,
    })
    expect(batteryFromStatus(status(0), 49)).toEqual({ level: 49, stale: true })
  })

  it("has no level before the first real reading", () => {
    expect(batteryFromStatus(status(0, false), null)).toBeNull()
  })
})

/** Cable-like link that answers queries from a queue of replies. */
class QueueLink implements Link {
  readonly wireless = false
  queries = 0
  constructor(private replies: Uint8Array[]) {}
  async write() {}
  async control() {}
  async query() {
    this.queries++
    return this.replies.shift() ?? new Uint8Array(64)
  }
}

const reply = (...bytes: number[]) => {
  const r = new Uint8Array(64)
  r.set(bytes)
  return r
}

describe("stale write acknowledgements", () => {
  it("are replies of zeros only", () => {
    expect(isStaleReply(getLighting(), reply())).toBe(true)
    expect(isStaleReply(getLighting(), reply(135, 0, 4))).toBe(false)
  })

  it("are read again instead of showing lighting as off", async () => {
    const link = new QueueLink([reply(), reply(135, 13, 0, 4, 0x10)])
    const device = new AjazzDevice(new SerialLink(link))
    expect((await device.lighting()).mode).toBe(13)
    expect(link.queries).toBe(2)
  })

  it("give up after a few tries and use the last reply", async () => {
    const link = new QueueLink([])
    const device = new AjazzDevice(new SerialLink(link))
    expect((await device.lighting()).mode).toBe(0)
    expect(link.queries).toBe(11)
  })
})

describe("reads after a write", () => {
  /** Answers with zeros until `busy` queries after a write have passed. */
  class BusyLink implements Link {
    readonly wireless = true
    asked: number[] = []
    /** Writes that came while it was busy: the keyboard drops these. */
    dropped = 0
    #busy = 0
    async control() {}
    async write() {
      if (this.#busy > 0) this.dropped++
      this.#busy = 3
    }
    async query(msg: number[]) {
      this.asked.push(msg[0])
      if (this.#busy > 0) {
        this.#busy--
        return reply()
      }
      return msg[0] === 132 ? reply(132, 1) : reply(...Array(64).fill(7))
    }
  }

  it("wait until the keyboard answers before reading an array", async () => {
    const link = new BusyLink()
    const device = new AjazzDevice(new SerialLink(link))
    await device.setProfile(1)
    expect((await device.array(7)).every((v) => v === 7)).toBe(true)
    // asked for the profile until it replied, then the two pages
    expect(link.asked).toEqual([132, 132, 132, 132, 229, 229])
    await device.array(7)
    expect(link.asked).toHaveLength(8) // nothing written: no extra read
  })

  it("wait even if a profile read was under way during the write", async () => {
    const link = new BusyLink()
    const device = new AjazzDevice(new SerialLink(link))
    // its answer comes before the write, so it says nothing about it
    const poll = device.profile()
    const write = device.setProfile(1)
    const read = device.array(7)
    await Promise.all([poll, write])
    expect((await read).every((v) => v === 7)).toBe(true)
    expect(link.asked).toEqual([132, 132, 132, 132, 132, 229, 229])
  })

  it("and writes wait until the write before is done", async () => {
    const link = new BusyLink()
    const device = new AjazzDevice(new SerialLink(link))
    await device.setArray(7, new Array(128).fill(1)) // three pages
    await device.setKey(0, 0, 0, 0x1e00)
    expect(link.dropped).toBe(0)
  })

  it("wait for reads that echo their header too", async () => {
    const link = new BusyLink()
    const device = new AjazzDevice(new SerialLink(link))
    await device.setKey(1, 2, 0, 0x1e00)
    await device.keymap(1, 2, [0])
    expect(link.asked).toEqual([132, 132, 132, 132, 138])
  })
})

describe("a lost reply", () => {
  const page = (value: number) => new Uint8Array(64).fill(value)

  it("isn't taken for an array of zeros", async () => {
    const link = new QueueLink([page(7), page(0), page(8)])
    const modes = await new AjazzDevice(new SerialLink(link)).array(7)
    expect(modes.slice(63, 65)).toEqual([7, 8])
  })

  it("doesn't change the other keys of a page that is written back", async () => {
    const link = new QueueLink([page(7), page(0), page(8)])
    const written: number[] = []
    link.write = async (msg?: ArrayLike<number>) => {
      written.push(...Array.from(msg!).slice(8))
    }
    await new AjazzDevice(new SerialLink(link)).patchArray(7, [70], 1)
    expect(written.filter((v) => v === 0)).toHaveLength(0)
  })

  it("is asked for again only a few times: zeros may be stored", async () => {
    const link = new QueueLink([])
    await new AjazzDevice(new SerialLink(link)).array(7)
    expect(link.queries).toBe(6)
  })
})
