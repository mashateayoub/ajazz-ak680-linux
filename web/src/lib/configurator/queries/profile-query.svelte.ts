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

import type { Battery } from "$lib/ajazz/protocol"
import { keyboardContext } from "$lib/keyboard"
import { Context, resource, type ResourceReturn } from "runed"
import { toast } from "svelte-sonner"
import { globalStateContext } from "../context.svelte"
import { keymapQueryContext } from "./keymap-query.svelte"
import { settingsQueryContext } from "./settings-query.svelte"
import { travelQueryContext } from "./travel-query.svelte"

/** The profile can also be switched on the keyboard (Fn shortcut): poll it. */
const PROFILE_REFETCH_INTERVAL = 3000

export class ProfileQuery {
  profile: ResourceReturn<number>
  battery: ResourceReturn<Battery | null>

  #keyboard = keyboardContext.get()
  #globalState = globalStateContext.get()
  #keymapQuery = keymapQueryContext.get()
  #travelQuery = travelQueryContext.get()
  #settingsQuery = settingsQueryContext.get()

  #timers: ReturnType<typeof setTimeout>[] = []
  #disposed = false

  /** Re-run `fn` after `ms` unless the configurator is gone. */
  #later(fn: () => void, ms: number) {
    if (this.#disposed) return
    const t = setTimeout(() => {
      this.#timers = this.#timers.filter((x) => x !== t)
      if (!this.#disposed) fn()
    }, ms)
    this.#timers.push(t)
  }

  /** Stop polling (configurator closed or keyboard disconnected). */
  dispose() {
    this.#disposed = true
    for (const t of this.#timers) clearTimeout(t)
    this.#timers = []
  }

  constructor() {
    this.profile = resource(
      () => {},
      async () => {
        try {
          const ret = await this.#keyboard.getProfile()
          // follow on-keyboard profile switches
          if (ret !== this.#globalState.profile)
            this.#globalState.setProfile(ret)
          return ret
        } finally {
          this.#later(() => this.profile.refetch(), PROFILE_REFETCH_INTERVAL)
        }
      },
    )
    this.battery = resource(
      () => {},
      async () => {
        try {
          return await this.#keyboard.getBattery()
        } finally {
          this.#later(() => this.battery.refetch(), 60_000)
        }
      },
    )
  }

  /** While > 0 (import/export running), the app doesn't switch profiles. */
  locks = $state(0)

  /** Run `fn` with app-initiated profile switches blocked. */
  async locked<T>(fn: () => Promise<T>): Promise<T> {
    this.locks++
    try {
      return await fn()
    } finally {
      this.locks--
    }
  }

  /** Make `profile` active on the keyboard (travel and lighting follow it). */
  async activate(profile: number) {
    if (this.locks > 0) {
      toast.error("Wait until the import or export has finished.")
      return
    }
    try {
      await this.#keyboard.setProfile(profile)
      this.#globalState.setProfile(profile)
      this.profile.mutate(profile)
    } catch (err) {
      toast.error(`Could not switch profile: ${err}`)
    }
  }

  async factoryReset() {
    try {
      await this.#keyboard.factoryReset()
    } catch (err) {
      toast.error(`Factory reset failed: ${err}`)
    } finally {
      this.profile.refetch()
      this.#keymapQuery.keymap.refetch()
      this.#travelQuery.travel.refetch()
      this.#travelQuery.mode.refetch()
      this.#settingsQuery.lighting.refetch()
      this.#settingsQuery.sleep.refetch()
      this.#settingsQuery.options.refetch()
    }
  }
}

export const profileQueryContext = new Context<ProfileQuery>(
  "ajazz-profile-query",
)
