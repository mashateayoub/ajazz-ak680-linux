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

import type { VendorEvent } from "$lib/ajazz/events"
import { MATRIX_SIZE } from "$lib/ajazz/protocol"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { LiveTravelQuery } from "./live-travel-query.svelte"

const W = 14

function setup({ pushesEvents = true } = {}) {
  const depth = new Array<number>(MATRIX_SIZE).fill(0)
  const listeners = new Set<(e: VendorEvent) => void>()
  const kb = {
    pushesEvents,
    asleep: false,
    reads: 0,
    requests: [] as boolean[],
    async liveTravel() {
      kb.reads++
      if (kb.asleep) throw new Error("asleep")
      return [...depth]
    },
    onEvent(f: (e: VendorEvent) => void) {
      listeners.add(f)
      return () => void listeners.delete(f)
    },
    async setTravelReports(on: boolean) {
      kb.requests.push(on)
    },
  }
  const press = (key: number, travel: number, report = true) => {
    depth[key] = travel
    if (report) for (const f of listeners) f({ type: "travel", key, travel })
  }
  return { kb, press, listeners, query: new LiveTravelQuery(kb) }
}

describe("LiveTravelQuery", () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it("polls until the keyboard pushes, then hardly at all", async () => {
    const { kb, press, query } = setup()
    query.enabled = true
    await vi.advanceTimersByTimeAsync(500)
    expect(kb.requests).toEqual([true])
    expect(kb.reads).toBeGreaterThan(8)
    expect(query.pushed).toBe(false)

    press(W, 120)
    expect(query.current?.[W]).toBe(120)
    const reads = kb.reads
    for (let d = 130; d <= 300; d += 10) {
      press(W, d)
      await vi.advanceTimersByTimeAsync(20)
      expect(query.current?.[W]).toBe(d)
    }
    expect(kb.reads).toBe(reads)
  })

  it("repeats a held depth so the scope keeps drawing", async () => {
    const { press, query } = setup()
    query.enabled = true
    press(W, 200)
    await vi.advanceTimersByTimeAsync(50)
    const before = query.current
    await vi.advanceTimersByTimeAsync(200)
    expect(query.current).not.toBe(before)
    expect(query.current?.[W]).toBe(200)
  })

  it("polls again when the reports stop, and asks for them anew", async () => {
    const { kb, press, query } = setup()
    query.enabled = true
    await vi.advanceTimersByTimeAsync(10)
    press(W, 300)
    await vi.advanceTimersByTimeAsync(100)
    press(W, 0, false) // the report was lost
    await vi.advanceTimersByTimeAsync(1600)
    expect(query.current?.[W]).toBe(0)
    expect(query.pushed).toBe(false)
    expect(kb.requests).toEqual([true, true])
  })

  it("corrects a lost report while another key keeps reporting", async () => {
    const { kb, press, query } = setup()
    const read = kb.liveTravel
    kb.liveTravel = async () => {
      await new Promise((r) => setTimeout(r, 40))
      return read()
    }
    query.enabled = true
    press(9, 200)
    press(9, 0, false)
    for (let t = 0; t < 2000; t += 10) {
      press(W, 100 + (t % 100))
      await vi.advanceTimersByTimeAsync(10)
    }
    await vi.advanceTimersByTimeAsync(20)
    expect(query.current?.[9]).toBe(0)
    expect(query.current?.[W]).toBe(190)
    expect(query.pushed).toBe(true)
  })

  it("asks again after the keyboard slept", async () => {
    const { kb, query } = setup()
    kb.asleep = true
    query.enabled = true
    await vi.advanceTimersByTimeAsync(10)
    expect(query.error).toContain("asleep")
    kb.asleep = false
    await vi.advanceTimersByTimeAsync(1100)
    expect(query.error).toBeNull()
    expect(kb.requests).toEqual([true, true])
  })

  it("passes on every change, pushed or polled", async () => {
    const { press, query } = setup()
    const seen: [number, number][] = []
    const stop = query.onSample((key, travel) => seen.push([key, travel]))
    query.enabled = true
    await vi.advanceTimersByTimeAsync(10)
    press(9, 40, false)
    await vi.advanceTimersByTimeAsync(60)
    press(W, 100)
    press(W, 120)
    expect(seen).toEqual([
      [9, 40],
      [W, 100],
      [W, 120],
    ])
    stop()
    press(W, 0)
    expect(seen.length).toBe(3)
  })

  it("only polls without the event interface", async () => {
    const { kb, query } = setup({ pushesEvents: false })
    query.enabled = true
    await vi.advanceTimersByTimeAsync(500)
    query.enabled = false
    expect(kb.requests).toEqual([])
    expect(kb.reads).toBeGreaterThan(8)
  })

  it("stops the reports and the polling when disabled or disposed", async () => {
    const { kb, press, listeners, query } = setup()
    query.enabled = true
    press(W, 100)
    query.dispose()
    expect(kb.requests).toEqual([true, false])
    expect(listeners.size).toBe(0)
    const { reads } = kb
    await vi.advanceTimersByTimeAsync(5000)
    expect(kb.reads).toBe(reads)
    query.enabled = true
    expect(kb.requests).toEqual([true, false])
  })
})
