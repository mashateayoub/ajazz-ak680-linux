import { describe, expect, it } from "vitest"
import { batteryFromStatus } from "./device"
import type { DongleStatus } from "./link"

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
