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
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { KeyboardSync } from "./keyboard-sync"

function setup() {
  let listener: ((e: VendorEvent) => void) | undefined
  const log: string[] = []
  const state = { busy: false, profile: 0 }
  const answer: Record<string, boolean> = {}
  const handler = (name: string) => async () => {
    log.push(name)
    if (name === "profile" && answer.switches) state.profile = 1
    return answer[name] ?? true
  }
  const sync = new KeyboardSync(
    {
      onEvent: (f) => {
        listener = f
        return () => (listener = undefined)
      },
    },
    {
      reset: handler("reset"),
      profile: handler("profile"),
      options: handler("options"),
      preset: handler("preset"),
      lighting: handler("lighting"),
      sleep: handler("sleep"),
    },
    { busy: () => state.busy, profile: () => state.profile },
  )
  const emit = (...types: Exclude<VendorEvent["type"], "travel">[]) =>
    types.forEach((type) => listener?.({ type }))
  return { sync, emit, log, state, answer, listening: () => !!listener }
}

describe("KeyboardSync", () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it("reads a setting once after a burst of events, within a second", async () => {
    const { emit, log } = setup()
    for (let i = 0; i < 5; i++) {
      emit("lighting")
      await vi.advanceTimersByTimeAsync(50)
    }
    expect(log).toEqual([])
    await vi.advanceTimersByTimeAsync(300)
    expect(log).toEqual(["lighting"])
  })

  it("leaves what a profile switch reloads anyway", async () => {
    const { emit, log, answer } = setup()
    answer.switches = true
    emit("lighting", "sleep", "preset", "profile")
    await vi.advanceTimersByTimeAsync(400)
    expect(log).toEqual(["profile", "sleep"])
  })

  it("reads everything once after a reset", async () => {
    const { emit, log } = setup()
    emit("lighting", "reset", "profile")
    await vi.advanceTimersByTimeAsync(2000)
    expect(log).toEqual(["reset"])
  })

  it("waits for a running Apply and tries again what wasn't possible", async () => {
    const { emit, log, state, answer } = setup()
    state.busy = true
    answer.lighting = false
    emit("lighting")
    await vi.advanceTimersByTimeAsync(3000)
    expect(log).toEqual([])
    state.busy = false
    await vi.advanceTimersByTimeAsync(600)
    expect(log).toEqual(["lighting"])
    answer.lighting = true
    await vi.advanceTimersByTimeAsync(5000)
    expect(log).toEqual(["lighting", "lighting"])
  })

  it("gives up after a while", async () => {
    const { emit, log, answer } = setup()
    answer.sleep = false
    emit("sleep")
    await vi.advanceTimersByTimeAsync(60_000)
    expect(log.length).toBe(20)
  })

  it("stops when disposed", async () => {
    const { sync, emit, log, listening } = setup()
    emit("lighting")
    sync.dispose()
    await vi.advanceTimersByTimeAsync(1000)
    expect(log).toEqual([])
    expect(listening()).toBe(false)
  })
})
