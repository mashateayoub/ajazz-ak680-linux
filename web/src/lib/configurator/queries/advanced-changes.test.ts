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
import type { AdvancedKey, AdvancedKeys } from "$lib/ajazz/advanced"
import { describe, expect, it } from "vitest"
import {
  advancedWrites,
  describeAdvanced,
  describeStages,
  mergeAdvanced,
  withAdvancedKey,
} from "./advanced-changes"

const NAMES = ["W", "A", "S", "D", "Q"]
const [W, A, S, D, Q] = [0, 1, 2, 3, 4]
const name = (k: number) => NAMES[k]
const none: AdvancedKeys = [null, null, null, null, null]
const snap = (partner: number): AdvancedKey => ({ type: "snap", partner })
const toggle: AdvancedKey = { type: "toggle", keycode: 5, repeat: false }

describe("withAdvancedKey", () => {
  it("sets both keys of a pair", () => {
    expect(withAdvancedKey(none, A, snap(D))).toEqual([
      null,
      snap(D),
      null,
      snap(A),
      null,
    ])
  })

  it("breaks up the pairs both keys were in", () => {
    const pairs = withAdvancedKey(withAdvancedKey(none, A, snap(D)), W, snap(S))
    expect(withAdvancedKey(pairs, A, snap(W))).toEqual([
      snap(A),
      snap(W),
      null,
      null,
      null,
    ])
    expect(withAdvancedKey(pairs, D, null)).toEqual([
      snap(S),
      null,
      snap(W),
      null,
      null,
    ])
  })

  it("does not pair a key with itself", () => {
    expect(withAdvancedKey(none, A, snap(A))).toEqual(none)
  })
})

describe("mergeAdvanced", () => {
  it("keeps the edit and what changed on the keyboard", () => {
    const next = withAdvancedKey(none, A, snap(D))
    const fresh = withAdvancedKey(none, Q, toggle)
    expect(mergeAdvanced(none, fresh, next)).toEqual([
      null,
      snap(D),
      null,
      snap(A),
      toggle,
    ])
  })

  it("leaves no half pair when both sides changed the same key", () => {
    const next = withAdvancedKey(none, A, snap(D))
    const fresh = withAdvancedKey(none, D, snap(S))
    const merged = mergeAdvanced(none, fresh, next)
    expect(merged).toEqual(next)
    expect(advancedWrites(fresh, merged).map((w) => w.key)).toEqual([A, S, D])
  })
})

describe("describeStages", () => {
  it("names holds by where they start and end", () => {
    expect(describeStages([3, 3, 2, 0])).toBe("held press–release")
    expect(describeStages([2, 0, 0, 1])).toBe("held press–bottom, tap release")
    expect(describeStages([2, 2, 1, 0])).toBe(
      "held press–bottom, held bottom–lift, tap lift",
    )
    expect(describeStages([0, 0, 0, 0])).toBe("nothing")
  })
})

describe("describeAdvanced", () => {
  const kc = (k: number) => `<${k}>`
  it("names a pair once", () => {
    const next = withAdvancedKey(none, A, snap(D))
    expect(describeAdvanced(none, next, name, kc)).toEqual([
      "A + D: Snap Tap pair",
    ])
    expect(describeAdvanced(next, none, name, kc)).toEqual([
      "A + D: Snap Tap pair removed",
    ])
  })

  it("shows old and new settings of single keys", () => {
    const next = withAdvancedKey(none, Q, toggle)
    expect(describeAdvanced(none, next, name, kc)).toEqual([
      "Q: normal key → Hold toggle (<5>)",
    ])
  })
})
