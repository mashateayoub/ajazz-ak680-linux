import { describe, expect, it } from "vitest"
import { simulate, stepKey, type Thresholds } from "./travel-model"

const fixed: Thresholds = {
  actuation: 120,
  release: 100,
  rtPress: 15,
  rtRelease: 20,
  rapidTrigger: false,
}
const rt: Thresholds = { ...fixed, rapidTrigger: true }

describe("travel model", () => {
  it("fixed actuation presses at the actuation point and releases above the release point", () => {
    const { events } = simulate([0, 110, 120, 200, 110, 99, 0], fixed)
    expect(events).toEqual([
      { index: 2, pressed: true },
      { index: 5, pressed: false },
    ])
  })

  it("rapid trigger releases on upward movement and re-presses on downward movement", () => {
    // press at 130, bottom at 300, lift 20 -> release, dip 15 -> press again
    const { events } = simulate([0, 130, 300, 285, 279, 290, 295, 0], rt)
    expect(events).toEqual([
      { index: 1, pressed: true },
      { index: 4, pressed: false },
      { index: 6, pressed: true },
      { index: 7, pressed: false },
    ])
  })

  it("rapid trigger always releases above the actuation point", () => {
    const { states } = simulate([200, 119], rt)
    expect(states).toEqual([true, false])
  })

  it("ignores movement inside the bottom dead zone", () => {
    // limit 3.20 mm: lifting from 3.50 to 3.35 mm is not an upward move
    const { events } = simulate([0, 350, 335], {
      ...rt,
      rtRelease: 10,
      limit: 320,
    })
    expect(events).toEqual([{ index: 1, pressed: true }])
  })

  it("continues from a carried-over state", () => {
    // pressed earlier (fixed mode); holding at 1.10 mm stays pressed
    const pressed = stepKey({ pressed: false, peak: 0, trough: 0 }, 200, fixed)
    const { states } = simulate([110, 110], fixed, pressed)
    expect(states).toEqual([true, true])
  })
})
