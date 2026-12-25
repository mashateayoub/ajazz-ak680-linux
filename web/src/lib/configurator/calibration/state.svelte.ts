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

import { Context } from "runed"
import { SvelteMap } from "svelte/reactivity"

/** Share of the nominal travel that counts as pressed all the way down. */
export const FULL_TRAVEL_SHARE = 0.85

/** Deepest travel seen per key while the full-travel calibration runs. */
export class CalibrationState {
  step: "idle" | "rest" | "travel" = $state("idle")
  /** A start or stop command is on its way to the keyboard. */
  busy = $state(false)
  deepest = new SvelteMap<number, number>()

  record(travel: number[] | undefined) {
    if (this.step !== "travel" || !travel) return
    travel.forEach((v, key) => {
      if (v > (this.deepest.get(key) ?? 0)) this.deepest.set(key, v)
    })
  }
}

export const calibrationStateContext = new Context<CalibrationState>(
  "ajazz-calibration-state",
)
