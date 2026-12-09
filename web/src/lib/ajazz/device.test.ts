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
  it("are recognised only for reads that echo their header", () => {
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
    expect(link.queries).toBe(4)
  })
})
