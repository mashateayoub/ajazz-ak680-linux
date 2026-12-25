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
import { advancedQueryContext } from "./advanced-query.svelte"
import { keymapQueryContext } from "./keymap-query.svelte"
import { macroQueryContext } from "./macro-query.svelte"
import { pictureQueryContext } from "./picture-query.svelte"
import { settingsQueryContext } from "./settings-query.svelte"
import { pendingChangesContext } from "./staged.svelte"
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
  #advancedQuery = advancedQueryContext.get()
  #macroQuery = macroQueryContext.get()
  #pictureQuery = pictureQueryContext.get()
  #settingsQuery = settingsQueryContext.get()
  #pending = pendingChangesContext.get()

  #timers: Record<string, ReturnType<typeof setTimeout>> = {}
  #disposed = false

  /**
   * Run `fn` after `ms` unless the configurator is gone. One pending timer
   * per name: a manual refetch replaces the scheduled poll instead of adding
   * another polling loop.
   */
  #later(name: string, fn: () => void, ms: number) {
    clearTimeout(this.#timers[name])
    if (this.#disposed) return
    this.#timers[name] = setTimeout(() => {
      delete this.#timers[name]
      if (!this.#disposed) fn()
    }, ms)
  }

  /** Stop polling (configurator closed or keyboard disconnected). */
  dispose() {
    this.#disposed = true
    for (const t of Object.values(this.#timers)) clearTimeout(t)
    this.#timers = {}
  }

  constructor() {
    this.profile = resource(
      () => {},
      async () => {
        try {
          const ret = await this.#keyboard.getProfile()
          // a backup goes through all profiles and comes back to this one
          if (this.#touring) return this.#globalState.profile
          // follow on-keyboard profile switches
          if (ret !== this.#globalState.profile) {
            if (this.#pending.forgetProfile())
              toast.info(
                `The keyboard switched to profile ${ret + 1}; unapplied changes for the previous profile were dropped.`,
              )
            this.#globalState.setProfile(ret)
          }
          return ret
        } finally {
          this.#later(
            "profile",
            () => this.profile.refetch(),
            PROFILE_REFETCH_INTERVAL,
          )
        }
      },
    )
    this.battery = resource(
      () => {},
      async () => {
        let ms = 60_000
        try {
          const b = await this.#keyboard.getBattery()
          // no fresh reading yet (keyboard asleep): look again sooner
          if (b === null || b.stale) ms = 10_000
          return b
        } finally {
          this.#later("battery", () => this.battery.refetch(), ms)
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

  #touring = false

  /**
   * Run `fn`, which may switch profiles and, with `writes`, change anything
   * on the keyboard; everything is read again afterwards.
   */
  tour<T>(fn: () => Promise<T>, { writes = false } = {}): Promise<T> {
    return this.#pending.hold(() =>
      this.locked(async () => {
        this.#touring = true
        try {
          return await fn()
        } finally {
          this.#touring = false
          if (writes) await this.#refetchAll()
        }
      }),
    )
  }

  /** Make `profile` active on the keyboard (travel and lighting follow it). */
  async activate(profile: number) {
    if (this.locks > 0) {
      toast.error("Wait until the import or export has finished.")
      return
    }
    if (this.#pending.dirty || this.#pending.busy) {
      toast.info(
        "Apply or discard your pending changes before switching profile.",
      )
      return
    }
    try {
      // nothing can be staged against the old profile's values meanwhile;
      // after the switch, edits wait until the new profile's data is loaded
      await this.#pending.hold(async () => {
        await this.#keyboard.setProfile(profile)
        this.#globalState.setProfile(profile)
        this.profile.mutate(profile)
      })
    } catch (err) {
      toast.error(`Could not switch profile: ${err}`)
    }
  }

  async factoryReset() {
    if (this.#pending.dirty || this.#pending.busy) {
      toast.info(
        "Apply or discard your pending changes before a factory reset.",
      )
      return
    }
    // stage nothing until everything has been read again
    await this.#pending.hold(async () => {
      try {
        await this.#keyboard.factoryReset()
      } catch (err) {
        toast.error(`Factory reset failed: ${err}`)
      } finally {
        await this.#refetchAll()
      }
    })
  }

  /** True if everything could be read. */
  async #refetchAll() {
    const all = [
      this.profile,
      this.#keymapQuery.keymap,
      this.#travelQuery.travel,
      this.#travelQuery.mode,
      this.#advancedQuery.keys,
      ...(this.#macroQuery.wanted ? [this.#macroQuery.macros] : []),
      ...(this.#pictureQuery.wanted ? [this.#pictureQuery.pictures] : []),
      this.#settingsQuery.lighting,
      this.#settingsQuery.sleep,
      this.#settingsQuery.options,
    ]
    // a failed read doesn't reject, it sets `error`
    await Promise.all(all.map((r) => r.refetch()))
    return all.every((r) => r.error === undefined)
  }

  /**
   * The keyboard was reset with its own shortcut: nothing shown is valid.
   * False until everything has been read again.
   */
  async reload() {
    if (this.#pending.busy) return false
    if (this.#pending.dirty)
      toast.info("The keyboard was reset; unapplied changes were dropped.")
    this.#pending.forgetAll()
    return this.#pending.hold(() => this.#refetchAll())
  }
}

export const profileQueryContext = new Context<ProfileQuery>(
  "ajazz-profile-query",
)
