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

import { keyboardContext } from "$lib/keyboard"
import { Context, resource, type ResourceReturn } from "runed"

/** ~20 Hz over USB; the dongle is slower and simply answers when it can. */
const LIVE_TRAVEL_INTERVAL = 50

export class LiveTravelQuery {
  travel: ResourceReturn<number[] | undefined>
  enabled = $state(false)
  error: string | null = $state(null)

  #keyboard = keyboardContext.get()
  #timer: ReturnType<typeof setTimeout> | undefined
  #disposed = false

  #later(ms: number) {
    clearTimeout(this.#timer)
    if (this.#disposed) return
    this.#timer = setTimeout(() => this.travel.refetch(), ms)
  }

  dispose() {
    this.#disposed = true
    this.enabled = false
    clearTimeout(this.#timer)
  }

  constructor() {
    this.travel = resource(
      () => this.enabled,
      async (enabled) => {
        if (!enabled || this.#disposed) return this.travel.current
        try {
          const ret = await this.#keyboard.liveTravel()
          this.error = null
          this.#later(LIVE_TRAVEL_INTERVAL)
          return ret
        } catch (err) {
          this.error = String(err)
          this.#later(1000)
          return this.travel.current
        }
      },
      { lazy: true },
    )
  }
}

export const liveTravelQueryContext = new Context<LiveTravelQuery>(
  "ajazz-live-travel-query",
)
