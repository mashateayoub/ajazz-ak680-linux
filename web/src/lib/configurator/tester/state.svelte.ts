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
import {
  initialKeyState,
  stepKey,
  type KeyModelState,
  type Thresholds,
} from "../performance/travel-model"

/**
 * A key pressed again this soon (ms) after its release: nobody taps that fast,
 * so the switch or its Rapid Trigger settings flutter.
 */
export const CHATTER_MS = 10

type KeyTrack = { model: KeyModelState; releasedAt: number }

/** What the key tester has seen since the last reset. */
export class KeyTesterState {
  deepest = new SvelteMap<number, number>()
  presses = new SvelteMap<number, number>()
  chatter = new SvelteMap<number, number>()
  /** Keep typed keys from scrolling the page or clicking buttons. */
  capture = $state(true)
  /** Key whose details are shown: the last one pressed or clicked. */
  key: number | null = $state(null)

  // not shown, so not reactive
  #tracks: Record<number, KeyTrack> = {}

  /**
   * The tester is opened: `depths` is where the keys are now. What they did
   * since it was closed wasn't seen; a key held down now isn't a new press.
   */
  resume(
    depths: number[] = [],
    thresholds: (key: number) => Thresholds | null,
  ) {
    this.#tracks = {}
    depths.forEach((depth, key) => {
      const t = depth > 0 ? thresholds(key) : null
      if (t)
        this.#tracks[key] = {
          model: stepKey(initialKeyState(), depth, t),
          releasedAt: -Infinity,
        }
    })
  }

  /** One depth sample; presses are counted the way the key is set up. */
  record(key: number, travel: number, time: number, t: Thresholds) {
    if (travel > (this.deepest.get(key) ?? 0)) this.deepest.set(key, travel)
    const track = (this.#tracks[key] ??= {
      model: initialKeyState(),
      releasedAt: -Infinity,
    })
    const was = track.model.pressed
    track.model = stepKey(track.model, travel, t)
    const is = track.model.pressed
    if (is === was) return
    if (!is) {
      track.releasedAt = time
      return
    }
    this.key = key
    this.presses.set(key, (this.presses.get(key) ?? 0) + 1)
    if (time - track.releasedAt < CHATTER_MS)
      this.chatter.set(key, (this.chatter.get(key) ?? 0) + 1)
  }

  reset() {
    this.deepest.clear()
    this.presses.clear()
    this.chatter.clear()
    this.key = null
    this.#tracks = {}
  }
}

export const keyTesterContext = new Context<KeyTesterState>(
  "ajazz-key-tester-state",
)
