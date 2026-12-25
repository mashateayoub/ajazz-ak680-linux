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
import { keyboardContext, type Keyboard } from "$lib/keyboard"
import { Context } from "runed"

/** ~20 Hz over USB; the dongle is slower and simply answers when it can. */
const POLL_INTERVAL = 50
/** After a failed read (keyboard asleep). */
const RETRY_INTERVAL = 1000
/**
 * While the keyboard pushes its travel, the whole array is still read now and
 * then: a lost report must not leave a key shown as pressed.
 */
const RESYNC_INTERVAL = 1500
/** Pushed samples are shown together, about once per screen frame ... */
const FRAME_INTERVAL = 16
/** ... and the last one is repeated, so the scope's trace keeps running. */
const HOLD_INTERVAL = 100
/** Read and pushed depth may differ by this much (0.01 mm). */
const TOLERANCE = 15

type Source = Pick<
  Keyboard,
  "liveTravel" | "onEvent" | "setTravelReports" | "pushesEvents"
>

export type SampleListener = (key: number, travel: number, time: number) => void

/**
 * Live depth of every key. The keyboard is asked to push each change; until
 * the first report arrives (old permission without the event interface,
 * firmware that ignores the command, or simply no key pressed) it is polled.
 */
export class LiveTravelQuery {
  /** Depth per matrix slot, 0.01 mm. */
  current: number[] | undefined = $state.raw(undefined)
  error: string | null = $state(null)
  /** Reports are arriving, so polling is down to a slow check. */
  pushed = $state(false)

  #keyboard: Source
  #enabled = false
  #run = 0
  #samples: SampleListener[] = []
  #frame: number[] = []
  #dirty = false
  /** When each key last reported. */
  #reportedAt = new Array<number>(MATRIX_SIZE).fill(-Infinity)
  #pollTimer: ReturnType<typeof setTimeout> | undefined
  #frameTimer: ReturnType<typeof setTimeout> | undefined
  #unsubscribe: (() => void) | undefined
  #disposed = false

  constructor(keyboard: Source = keyboardContext.get()) {
    this.#keyboard = keyboard
  }

  get enabled() {
    return this.#enabled
  }

  set enabled(on: boolean) {
    if (on === this.#enabled || (on && this.#disposed)) return
    this.#enabled = on
    if (on) this.#start()
    else this.#stop()
  }

  /**
   * Every depth change of every key, unlike `current`, which is updated about
   * once per frame. `time` is in ms.
   */
  onSample(listener: SampleListener) {
    this.#samples = [...this.#samples, listener]
    return () => {
      this.#samples = this.#samples.filter((f) => f !== listener)
    }
  }

  #emit(key: number, travel: number, time: number) {
    for (const f of this.#samples) f(key, travel, time)
  }

  dispose() {
    this.enabled = false
    this.#disposed = true
  }

  #start() {
    this.#run++
    this.#unsubscribe = this.#keyboard.onEvent((e) => this.#onEvent(e))
    this.#request(true)
    void this.#poll(this.#run)
  }

  #stop() {
    this.#run++
    this.#unsubscribe?.()
    this.#unsubscribe = undefined
    this.#request(false)
    clearTimeout(this.#pollTimer)
    this.#fallBack()
    this.error = null
  }

  /** Not fatal: without reports the array is polled. */
  #request(on: boolean) {
    if (this.#keyboard.pushesEvents)
      this.#keyboard.setTravelReports(on).catch(() => {})
  }

  #onEvent(e: VendorEvent) {
    if (e.type !== "travel" || e.key >= MATRIX_SIZE) return
    const now = performance.now()
    this.#reportedAt[e.key] = now
    if (this.#frame.length === 0) this.#frame = new Array(MATRIX_SIZE).fill(0)
    this.#frame[e.key] = e.travel
    this.#dirty = true
    this.#emit(e.key, e.travel, now)
    if (this.pushed) return
    this.pushed = true
    this.#later(this.#run, RESYNC_INTERVAL)
    this.#show(0)
  }

  /** Show the pushed samples from now on (`quiet` ms since the last change). */
  #show(quiet: number) {
    if (this.#dirty || quiet >= HOLD_INTERVAL) {
      this.current = [...this.#frame]
      this.#dirty = false
      quiet = 0
    }
    clearTimeout(this.#frameTimer)
    this.#frameTimer = setTimeout(
      () => this.#show(quiet + FRAME_INTERVAL),
      FRAME_INTERVAL,
    )
  }

  /** Back to polling until the next report. */
  #fallBack() {
    this.pushed = false
    this.#dirty = false
    clearTimeout(this.#frameTimer)
  }

  #later(run: number, ms: number) {
    clearTimeout(this.#pollTimer)
    this.#pollTimer = setTimeout(() => void this.#poll(run), ms)
  }

  async #poll(run: number) {
    const started = performance.now()
    let frame: number[]
    try {
      frame = await this.#keyboard.liveTravel()
    } catch (err) {
      if (run !== this.#run) return
      this.error = String(err)
      this.#fallBack()
      this.#later(run, RETRY_INTERVAL)
      return
    }
    if (run !== this.#run) return
    // it slept or lost the link: it may have forgotten the request
    if (this.error !== null) this.#request(true)
    this.error = null
    // for keys that reported meanwhile, the report is newer than what was read
    const newer = this.#reportedAt.map((at) => at >= started)
    const moved = frame.some(
      (d, i) => !newer[i] && Math.abs(d - (this.#frame[i] ?? 0)) > TOLERANCE,
    )
    if (this.pushed && moved && !newer.includes(true)) {
      // keys moved without a report: the reports have stopped
      this.#fallBack()
      this.#request(true)
    }
    const before = this.#frame
    this.#frame = frame.map((d, i) => (newer[i] ? before[i] : d))
    const now = performance.now()
    this.#frame.forEach((d, i) => {
      if (d !== (before[i] ?? 0)) this.#emit(i, d, now)
    })
    this.current = [...this.#frame]
    this.#later(run, this.pushed ? RESYNC_INTERVAL : POLL_INTERVAL)
  }
}

export const liveTravelQueryContext = new Context<LiveTravelQuery>(
  "ajazz-live-travel-query",
)
