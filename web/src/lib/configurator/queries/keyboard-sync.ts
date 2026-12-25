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
import type { Keyboard } from "$lib/keyboard"

/** Shortcuts repeat while held: wait for the events to settle. */
const SETTLE = 300
/** A handler that couldn't run (loading, Apply running): try again. */
const RETRY = 500
const TRIES = 20

type Change = Exclude<VendorEvent["type"], "travel">
/** Re-read one setting; false if that isn't possible right now. */
type Handler = () => Promise<boolean>

/** `reset` covers everything; a new profile brings its own settings. */
const ORDER: Change[] = [
  "reset",
  "profile",
  "options",
  "preset",
  "lighting",
  "sleep",
]

/**
 * Shows changes made on the keyboard itself (profile, lighting, preset, OS
 * mode ... switched with Fn shortcuts). The keyboard only reports what kind of
 * setting changed, so that setting is read again.
 */
export class KeyboardSync {
  #changed: Change[] = []
  #timer: ReturnType<typeof setTimeout> | undefined
  #running = false
  #tries = 0
  #disposed = false
  #unsubscribe: () => void

  constructor(
    keyboard: Pick<Keyboard, "onEvent">,
    private handlers: Record<Change, Handler>,
    private state: { busy: () => boolean; profile: () => number },
  ) {
    this.#unsubscribe = keyboard.onEvent((e) => {
      if (e.type === "travel") return
      this.#mark(e.type)
      this.#tries = 0
      this.#later(SETTLE)
    })
  }

  dispose() {
    this.#disposed = true
    this.#unsubscribe()
    clearTimeout(this.#timer)
  }

  #mark(change: Change) {
    if (!this.#changed.includes(change)) this.#changed.push(change)
  }

  #later(ms: number) {
    clearTimeout(this.#timer)
    if (this.#disposed) return
    this.#timer = setTimeout(() => void this.#run(), ms)
  }

  async #run() {
    // one pass at a time; what is reported meanwhile gets the next one
    if (this.#running) return
    if (this.state.busy()) {
      this.#later(RETRY)
      return
    }
    this.#running = true
    const changed = this.#changed
    this.#changed = []
    const failed: Change[] = []
    const profile = this.state.profile()
    for (const change of ORDER) {
      if (this.#disposed) return
      if (!changed.includes(change)) continue
      // read anew because the profile switched
      if (
        (change === "preset" || change === "lighting") &&
        this.state.profile() !== profile
      )
        continue
      const done = await this.handlers[change]().catch(() => false)
      if (!done) failed.push(change)
      else if (change === "reset") break
    }
    this.#running = false
    const reported = this.#changed.length > 0
    if (failed.length > 0 && ++this.#tries < TRIES)
      for (const change of failed) this.#mark(change)
    if (this.#changed.length > 0) this.#later(reported ? SETTLE : RETRY)
  }
}
