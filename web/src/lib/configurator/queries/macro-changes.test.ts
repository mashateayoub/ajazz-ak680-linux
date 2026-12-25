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
import type { Macro, MacroEvent } from "$lib/ajazz/macros"
import { describe, expect, it } from "vitest"
import {
  describeMacros,
  macroDuration,
  MacroRecorder,
  macroWrites,
  type RecordedKey,
} from "./macro-changes"

const A: RecordedKey = { type: "key", usage: 4 }
const SHIFT: RecordedKey = { type: "key", usage: 0xe1 }
const event = (key: RecordedKey, down: boolean, delay: number): MacroEvent => ({
  ...key,
  down,
  delay,
})
const macro = (repeat: number, ...events: MacroEvent[]): Macro => ({
  repeat,
  events,
})
const tap = macro(1, event(A, true, 10), event(A, false, 20))

describe("recording", () => {
  it("keeps the time between the keys", () => {
    const r = new MacroRecorder()
    r.record(SHIFT, true, 1000)
    r.record(A, true, 1040.4)
    r.record(A, false, 1100)
    r.record(SHIFT, false, 1100.2)
    expect(r.finish(5000)).toEqual([
      event(SHIFT, true, 40),
      event(A, true, 60),
      event(A, false, 1),
      event(SHIFT, false, 10),
    ])
  })

  it("keeps gaps that are longer than one event can hold", () => {
    const r = new MacroRecorder()
    r.record(A, true, 0)
    r.record(A, false, 150_000)
    expect(r.finish(150_000)).toEqual([
      event(A, true, 65535),
      { type: "pause", delay: 65535 },
      { type: "pause", delay: 18930 },
      event(A, false, 10),
    ])
  })

  it("can use the same pause everywhere", () => {
    const r = new MacroRecorder(25)
    r.record(A, true, 0)
    r.record(A, false, 500)
    expect(r.finish(900)).toEqual([event(A, true, 25), event(A, false, 25)])
  })

  it("never leaves a key held", () => {
    const r = new MacroRecorder()
    r.record(SHIFT, true, 0)
    r.record(A, true, 10)
    expect(r.finish(30).slice(2)).toEqual([
      event(A, false, 1),
      event(SHIFT, false, 10),
    ])
  })

  it("ignores releases of keys that were down before it started", () => {
    const r = new MacroRecorder()
    expect(r.record(A, false, 0)).toBe(false)
    expect(r.record(A, true, 1)).toBe(true)
    expect(r.record(A, true, 2)).toBe(false)
    expect(r.events).toHaveLength(1)
  })
})

describe("staged macros", () => {
  it("write only the slots that changed", () => {
    expect(
      macroWrites([tap, null, "unknown", tap], [tap, tap, "unknown", null]),
    ).toEqual([
      { index: 1, macro: tap },
      { index: 3, macro: null },
    ])
  })

  it("are described", () => {
    const longer = macro(3, ...tap.events, event(A, true, 1))
    expect(
      describeMacros([null, tap, "unknown", tap], [tap, null, tap, longer]),
    ).toEqual([
      "Macro 1: new, 2 steps",
      "Macro 2: deleted",
      "Macro 3: replaced, 2 steps",
      "Macro 4: played 1 → 3 times; changed, 3 steps",
    ])
  })

  it("know how long they take", () => {
    expect(macroDuration(tap)).toBe(30)
  })
})
