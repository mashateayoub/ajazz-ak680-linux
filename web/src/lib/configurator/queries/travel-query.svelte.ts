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

import type { KeyTravel } from "$lib/ajazz/device"
import { RAPID_TRIGGER, type MagnetismMode } from "$lib/ajazz/protocol"
import { keyboardContext } from "$lib/keyboard"
import { Context, resource, type ResourceReturn } from "runed"
import { optimisticUpdate } from "."
import { globalStateContext } from "../context.svelte"

export class TravelQuery {
  travel: ResourceReturn<KeyTravel[]>
  mode: ResourceReturn<MagnetismMode>

  #keyboard = keyboardContext.get()
  #profile = $derived(globalStateContext.get().profile)

  constructor() {
    this.travel = resource(
      () => ({ profile: this.#profile }),
      () => this.#keyboard.getTravel(),
    )
    this.mode = resource(
      () => ({ profile: this.#profile }),
      () => this.#keyboard.getMagnetismMode(),
    )
  }

  async setRapidTrigger(keys: number[], enabled: boolean) {
    if (keys.length === 0) return
    const profile = this.#profile
    const bit = (m: number) =>
      enabled ? m | RAPID_TRIGGER : m & ~RAPID_TRIGGER & 0xff
    await optimisticUpdate({
      resource: this.travel,
      optimisticFn: (current) =>
        current.map((t, i) =>
          keys.includes(i) ? { ...t, mode: bit(t.mode) } : t,
        ),
      updateFn: () =>
        this.#keyboard.setRapidTrigger({ keys, enabled, profile }),
    })
  }

  async set(keys: number[], patch: Partial<Omit<KeyTravel, "mode">>) {
    if (keys.length === 0) return
    const profile = this.#profile
    await optimisticUpdate({
      resource: this.travel,
      optimisticFn: (current) =>
        current.map((t, i) => (keys.includes(i) ? { ...t, ...patch } : t)),
      updateFn: () => this.#keyboard.setTravel({ keys, patch, profile }),
    })
  }

  async setMode(mode: MagnetismMode) {
    const profile = this.#profile
    await optimisticUpdate({
      resource: this.mode,
      optimisticFn: () => mode,
      updateFn: () => this.#keyboard.setMagnetismMode(mode, profile),
    })
    // presets change the per-key values on the keyboard
    this.travel.refetch()
  }
}

export const travelQueryContext = new Context<TravelQuery>("ajazz-travel-query")
