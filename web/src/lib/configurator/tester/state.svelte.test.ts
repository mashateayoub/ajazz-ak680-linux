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
import { CHATTER_MS, KeyTesterState } from "./state.svelte"

const fixed = {
  actuation: 100,
  release: 80,
  rtPress: 10,
  rtRelease: 10,
  rapidTrigger: false,
}

describe("KeyTesterState", () => {
  it("counts presses with the key's own points and holds the deepest", () => {
    const s = new KeyTesterState()
    ;[50, 120, 300, 90, 70, 0, 110, 0].forEach((d, i) =>
      s.record(14, d, i * 50, fixed),
    )
    expect(s.presses.get(14)).toBe(2)
    expect(s.deepest.get(14)).toBe(300)
    expect(s.chatter.size).toBe(0)
    expect(s.key).toBe(14)
  })

  it("tells chatter from fast tapping", () => {
    const s = new KeyTesterState()
    s.record(1, 100, 0, fixed)
    s.record(1, 70, 40, fixed)
    s.record(1, 100, 40 + CHATTER_MS, fixed)
    expect(s.chatter.get(1)).toBeUndefined()
    s.record(1, 70, 90, fixed)
    s.record(1, 100, 92, fixed)
    expect(s.chatter.get(1)).toBe(1)
    expect(s.presses.get(1)).toBe(3)
  })

  it("follows Rapid Trigger", () => {
    const s = new KeyTesterState()
    const rt = { ...fixed, rapidTrigger: true }
    ;[150, 135, 150, 135, 150].forEach((d, i) => s.record(2, d, i * 60, rt))
    expect(s.presses.get(2)).toBe(3)
  })

  it("goes on from where the keys are when it is opened again", () => {
    const s = new KeyTesterState()
    s.record(4, 200, 0, fixed)
    s.record(5, 200, 0, fixed)
    // 4 was released meanwhile, 5 is still held and 6 was pressed
    const depths = [0, 0, 0, 0, 0, 200, 200]
    s.resume(depths, () => fixed)
    s.record(4, 200, 100, fixed)
    s.record(5, 210, 100, fixed)
    s.record(6, 210, 100, fixed)
    expect([4, 5, 6].map((k) => s.presses.get(k))).toEqual([2, 1, undefined])
  })

  it("starts over on reset", () => {
    const s = new KeyTesterState()
    s.record(3, 200, 0, fixed)
    s.reset()
    expect([s.deepest.size, s.presses.size, s.key]).toEqual([0, 0, null])
    s.record(3, 200, 10, fixed)
    expect(s.presses.get(3)).toBe(1)
  })
})
