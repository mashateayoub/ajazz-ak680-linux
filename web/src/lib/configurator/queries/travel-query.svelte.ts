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
import { RAPID_TRIGGER } from "$lib/ajazz/protocol"
import { keyboardContext } from "$lib/keyboard"
import { Context, resource, type ResourceReturn } from "runed"
import { toast } from "svelte-sonner"
import { globalStateContext } from "../context.svelte"
import { describeTravel, mergeTravel, travelWrites } from "./changes"
import { pendingChangesContext, Staged } from "./staged.svelte"

export class TravelQuery {
  travel: ResourceReturn<KeyTravel[]>
  stagedTravel: Staged<KeyTravel[]>

  #keyboard = keyboardContext.get()
  #profile = $derived(globalStateContext.get().profile)
  /** Profile the loaded data belongs to (null while loading). */
  #travelProfile: number | null = $state(null)

  /** What the keyboard uses now, without edits that aren't applied yet. */
  get applied(): KeyTravel[] | undefined {
    return this.stagedTravel.base ?? this.travel.current
  }

  /**
   * Right after a profile switch the previous profile's values are still
   * shown; an edit made then would take them as the keyboard's values.
   */
  #ready() {
    const r = this.travel
    if (this.#travelProfile === this.#profile && !r.loading) return true
    // a read failed (keyboard asleep): try again rather than stay stuck
    if (r.error !== undefined && !r.loading && !this.stagedTravel.dirty) {
      void this.stagedTravel.refresh()
      toast.info("Reading the keyboard again; try in a moment.")
    } else toast.info("Performance settings are still loading; try again.")
    return false
  }

  constructor() {
    this.travel = resource(
      () => ({ profile: this.#profile }),
      async (p) => {
        this.#travelProfile = null
        const travel = await this.#keyboard.getTravel()
        this.#travelProfile = p.profile
        return travel
      },
    )
    const pending = pendingChangesContext.get()
    const { metadata } = this.#keyboard
    const name = (key: number) => metadata.keyNames[String(key)] ?? `key ${key}`
    this.stagedTravel = pending.register(
      new Staged(this.travel, {
        label: "Performance",
        perProfile: true,
        describe: (base, next) => describeTravel(base, next, name),
        merge: mergeTravel,
        write: async (base, next) => {
          const profile = this.#profile
          for (const w of travelWrites(base, next)) {
            if (w.kind === "value")
              await this.#keyboard.setTravel({
                keys: w.keys,
                patch: { [w.field]: w.value } as Partial<KeyTravel>,
                profile,
              })
            else
              await this.#keyboard.setRapidTrigger({
                keys: w.keys,
                enabled: w.enabled,
                profile,
              })
          }
        },
      }),
    )
  }

  /**
   * Show travel values changed on the keyboard itself, keeping unapplied
   * edits. False if it has to be tried again later.
   */
  async sync(): Promise<boolean> {
    if (this.#travelProfile !== this.#profile) return false
    return this.stagedTravel.syncProfile(() => this.#keyboard.getTravel())
  }

  setRapidTrigger(keys: number[], enabled: boolean) {
    if (keys.length === 0 || !this.#ready()) return
    const bit = (m: number) =>
      enabled ? m | RAPID_TRIGGER : m & ~RAPID_TRIGGER & 0xff
    this.stagedTravel.stage((current) =>
      current.map((t, i) =>
        keys.includes(i) ? { ...t, mode: bit(t.mode) } : t,
      ),
    )
  }

  set(keys: number[], patch: Partial<Omit<KeyTravel, "mode">>) {
    if (keys.length === 0 || !this.#ready()) return
    this.stagedTravel.stage((current) =>
      current.map((t, i) => (keys.includes(i) ? { ...t, ...patch } : t)),
    )
  }
}

export const travelQueryContext = new Context<TravelQuery>("ajazz-travel-query")
