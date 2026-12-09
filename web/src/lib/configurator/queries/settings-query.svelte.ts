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

import type { KeyboardOptions, Lighting, SleepTimes } from "$lib/ajazz/protocol"
import { keyboardContext } from "$lib/keyboard"
import { Context, resource, type ResourceReturn } from "runed"
import { toast } from "svelte-sonner"
import { optimisticUpdate } from "."
import { globalStateContext } from "../context.svelte"
import { keymapQueryContext } from "./keymap-query.svelte"

export class SettingsQuery {
  lighting: ResourceReturn<Lighting>
  sleep: ResourceReturn<SleepTimes>
  options: ResourceReturn<KeyboardOptions>

  #keyboard = keyboardContext.get()
  #profile = $derived(globalStateContext.get().profile)
  #keymapQuery = keymapQueryContext.get()

  constructor() {
    this.lighting = resource(
      () => ({ profile: this.#profile }),
      async (p) => {
        this.lightingProfile = null
        const lighting = await this.#keyboard.getLighting()
        this.lightingProfile = p.profile
        return lighting
      },
    )
    this.sleep = resource(
      () => {},
      () => this.#keyboard.getSleepTimes(),
    )
    this.options = resource(
      () => {},
      () => this.#keyboard.getKeyboardOptions(),
    )
  }

  /** Profile the loaded lighting belongs to (null while loading). */
  lightingProfile: number | null = $state(null)

  /** Whether `lighting` shows the current profile, so it can be edited. */
  get lightingReady() {
    return this.lightingProfile === this.#profile && !this.lighting.loading
  }

  async setLighting(lighting: Lighting) {
    const profile = this.#profile
    // a full lighting write built from another profile's values would
    // replace this profile's effect/colour too
    if (!this.lightingReady) {
      toast.info("Lighting is still loading; try again in a moment.")
      return false
    }
    return optimisticUpdate({
      resource: this.lighting,
      optimisticFn: () => lighting,
      updateFn: () => this.#keyboard.setLighting(lighting, profile),
    })
  }

  setSleep(times: SleepTimes) {
    return optimisticUpdate({
      resource: this.sleep,
      optimisticFn: () => times,
      updateFn: () => this.#keyboard.setSleepTimes(times),
    })
  }

  async setOptions(options: KeyboardOptions) {
    await optimisticUpdate({
      resource: this.options,
      optimisticFn: () => options,
      updateFn: () => this.#keyboard.setKeyboardOptions(options),
    })
    // the Fn layer shown in Remap depends on the OS mode / Fn index
    this.#keymapQuery.keymap.refetch()
  }
}

export const settingsQueryContext = new Context<SettingsQuery>(
  "ajazz-settings-query",
)
