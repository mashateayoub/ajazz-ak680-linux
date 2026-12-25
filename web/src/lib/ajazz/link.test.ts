import { describe, expect, it } from "vitest"
import { Checksum, frame } from "./checksum"
import {
  decodeDongleStatus,
  DongleLink,
  NotOnlineError,
  SerialLink,
  WiredLink,
  WRITE_GAP,
  type FeaturePort,
} from "./link"

const noSleep = async () => {}

describe("checksum", () => {
  it("BIT7 makes bytes 0..7 sum to 0xFF", () => {
    const p = frame([0xf1], Checksum.BIT7)
    expect(p.length).toBe(64)
    expect(p[7]).toBe(~0xf1 & 0xff)
    expect(p.subarray(0, 8).reduce((a, b) => a + b, 0) & 0xff).toBe(0xff)
  })

  it("BIT8 writes byte 8 and leaves byte 7 alone", () => {
    const p = frame([0x06, 1, 2, 3, 4, 5, 6, 7], Checksum.BIT8)
    expect(p[8]).toBe(~(0x06 + 1 + 2 + 3 + 4 + 5 + 6 + 7) & 0xff)
    expect(p[7]).toBe(7)
  })

  it("NONE leaves the payload unchanged", () => {
    const msg = Array.from({ length: 64 }, (_, i) => i)
    expect(Array.from(frame(msg, Checksum.NONE))).toEqual(msg)
  })

  it("rejects oversized commands", () => {
    expect(() => frame(new Array(65).fill(0), Checksum.NONE)).toThrow(
      RangeError,
    )
  })
})

describe("dongle status", () => {
  it("decodes the reply captured from the AK680 MAX dongle", () => {
    const r = new Uint8Array(64)
    r.set([0x01, 0x37, 0x64, 0x00, 0x01, 0x01, 0x01])
    expect(decodeDongleStatus(r)).toEqual({
      keyboardBattery: 0x37,
      keyboardOnline: true,
      keyboardPresent: true,
      replyReady: true,
    })
  })

  it("treats a mouse-slot report as keyboard offline", () => {
    const r = new Uint8Array(64)
    r.set([1, 0, 80, 1, 0, 0, 2])
    expect(decodeDongleStatus(r).keyboardOnline).toBe(false)
  })
})

/** Feature-report level simulation of the dongle (mirrors tests/test_driver.py). */
class FakeDongle implements FeaturePort {
  log: number[][] = []
  buf: Uint8Array = new Uint8Array(64)
  pending: Uint8Array | null = null
  busyPolls = 0
  keyboardAsleep = false

  async send(data: Uint8Array) {
    const cmd = data[0]
    this.log.push(cmd === 0xf6 ? [cmd, data[1]] : [cmd])
    if (cmd === 0xf7) {
      const ready = this.busyPolls > 0 ? 0 : 1
      this.busyPolls = Math.max(0, this.busyPolls - 1)
      this.buf = new Uint8Array(64)
      this.buf.set([1, 54, 100, this.keyboardAsleep ? 1 : 0, 1, ready, 1])
    } else if (cmd === 0xfc) {
      this.buf = this.pending ?? new Uint8Array(64)
    } else if (cmd !== 0xf6 && cmd !== 0xfe) {
      this.pending =
        cmd === 0x8f
          ? Uint8Array.from([0x8f, 0x27, 0x09, ...new Array(61).fill(0)])
          : data.slice()
      this.busyPolls = 2
    }
  }

  async receive() {
    return this.buf.slice()
  }
}

describe("DongleLink", () => {
  it("routes to the keyboard once, waits for reply-ready, then fetches", async () => {
    const dongle = new FakeDongle()
    const link = new DongleLink(dongle, noSleep)
    const r = await link.query([0x87])
    expect(r[0]).toBe(0x87)
    expect(dongle.log[0]).toEqual([0xf7])
    expect(dongle.log).toContainEqual([0xf6, 0x0a])
    expect(dongle.log.at(-1)).toEqual([0xfc])
    // two busy polls before ready
    const afterCmd = dongle.log.slice(
      dongle.log.findIndex((c) => c[0] === 0x87) + 1,
    )
    expect(afterCmd.filter((c) => c[0] === 0xf7).length).toBe(3)

    await link.query([0x84])
    expect(dongle.log.filter((c) => c[0] === 0xf6).length).toBe(1)
  })

  it("sends dongle control commands without routing to the keyboard", async () => {
    const dongle = new FakeDongle()
    const link = new DongleLink(dongle, noSleep)
    await link.control([0xfe, 0x40])
    expect(dongle.log).toEqual([[0xfe]])
    const r = await link.query([0x8f])
    expect(r.subarray(0, 3)).toEqual(Uint8Array.from([0x8f, 0x27, 0x09]))
    // the setup command came before any routing
    expect(dongle.log.findIndex((c) => c[0] === 0xfe)).toBeLessThan(
      dongle.log.findIndex((c) => c[0] === 0xf6),
    )
  })

  it("raises NotOnlineError when the keyboard sleeps", async () => {
    const dongle = new FakeDongle()
    dongle.keyboardAsleep = true
    const link = new DongleLink(dongle, noSleep)
    await expect(link.query([0x87])).rejects.toBeInstanceOf(NotOnlineError)
  })

  it("reports when the keyboard goes offline and comes back", async () => {
    const dongle = new FakeDongle()
    const link = new DongleLink(dongle, noSleep, () => 0)
    const seen: boolean[] = []
    link.onOnlineChange = (online) => seen.push(online)
    await link.readStatus()
    await link.readStatus()
    dongle.keyboardAsleep = true
    await link.readStatus()
    dongle.keyboardAsleep = false
    await link.readStatus()
    // only changes are reported
    expect(seen).toEqual([true, false, true])
  })

  it("times out when the keyboard never answers", async () => {
    const dongle = new FakeDongle()
    let t = 0
    const link = new DongleLink(
      dongle,
      async (ms) => void (t += ms),
      () => t,
    )
    await link.query([0x84]) // route first
    dongle.busyPolls = 1e9
    dongle.send = async function (data) {
      this.log.push([data[0]])
      if (data[0] === 0xf7) {
        this.buf = new Uint8Array(64)
        this.buf.set([1, 54, 100, 0, 1, 0, 1])
      }
    }
    await expect(link.query([0x84])).rejects.toThrow(/timeout/)
  })

  it("asks once more when a read isn't answered", async () => {
    const dongle = new FakeDongle()
    let time = 0
    const link = new DongleLink(dongle, noSleep, () => (time += 100))
    const send = dongle.send.bind(dongle)
    let lost = 1
    dongle.send = async (d) => {
      await send(d)
      if (d[0] === 0x84 && lost-- > 0) dongle.busyPolls = Infinity
      else if (d[0] === 0x84) dongle.busyPolls = 2
    }
    expect((await link.query([0x84]))[0]).toBe(0x84)
    expect(dongle.log.filter((c) => c[0] === 0x84)).toHaveLength(2)
  })
})

describe("WiredLink", () => {
  it("sends the framed command and reads the reply", async () => {
    const sent: Uint8Array[] = []
    const port: FeaturePort = {
      send: async (d) => void sent.push(d),
      receive: async () => Uint8Array.from([0x84, 2, ...new Array(62).fill(0)]),
    }
    const r = await new WiredLink(port, noSleep).query([0x84])
    expect(sent[0][7]).toBe(~0x84 & 0xff)
    expect(r[1]).toBe(2)
  })
})

describe("writes", () => {
  it("leave the keyboard time to store them, on a cable and a dongle", async () => {
    for (const make of [
      (port: FeaturePort, wait: (ms: number) => Promise<void>) =>
        new WiredLink(port, wait),
      (port: FeaturePort, wait: (ms: number) => Promise<void>) =>
        new DongleLink(port, wait),
    ]) {
      const waits: number[] = []
      const link = make(new FakeDongle(), async (ms) => void waits.push(ms))
      await link.write([0x0a, 0])
      expect(waits.at(-1)).toBe(WRITE_GAP)
      await link.query([0x84])
      expect(waits.at(-1)).toBeLessThan(WRITE_GAP)
    }
  })
})

describe("SerialLink", () => {
  it("never interleaves transactions", async () => {
    const order: string[] = []
    const inner = {
      wireless: false,
      control: async () => {},
      write: async () => {},
      query: async (msg: ArrayLike<number>) => {
        order.push(`start ${msg[0]}`)
        await new Promise((r) => setTimeout(r, 5))
        order.push(`end ${msg[0]}`)
        return new Uint8Array(64)
      },
    }
    const link = new SerialLink(inner)
    await Promise.all([link.query([1]), link.query([2])])
    expect(order).toEqual(["start 1", "end 1", "start 2", "end 2"])
  })

  it("keeps working after a failed transaction", async () => {
    let fail = true
    const link = new SerialLink({
      wireless: false,
      control: async () => {},
      write: async () => {},
      query: async () => {
        if (fail) {
          fail = false
          throw new Error("boom")
        }
        return new Uint8Array(64)
      },
    })
    await expect(link.query([1])).rejects.toThrow("boom")
    await expect(link.query([1])).resolves.toHaveLength(64)
  })
})

describe("DongleLink writes", () => {
  it("report a write the keyboard never confirms", async () => {
    const dongle = new FakeDongle()
    let t = 0
    const link = new DongleLink(
      dongle,
      async (ms) => void (t += ms),
      () => t,
    )
    await link.query([0x84]) // routed and online
    const send = dongle.send.bind(dongle)
    dongle.send = async (data) => {
      await send(data)
      if (data[0] === 0xf7) dongle.buf[5] = 0 // never reply-ready
    }
    await expect(link.write([0x07, 1])).rejects.toThrow(/not confirmed/)
  })

  it("resolve once the keyboard is ready again", async () => {
    const dongle = new FakeDongle()
    const link = new DongleLink(dongle, noSleep)
    await expect(link.write([0x07, 1])).resolves.toBeUndefined()
  })
})
