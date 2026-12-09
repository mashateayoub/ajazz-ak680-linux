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
import { toast } from "svelte-sonner"
import { globalStateContext } from "../context.svelte"
import {
  describeMode,
  describeTravel,
  mergeTravel,
  travelWrites,
} from "./changes"
import { pendingChangesContext, rebase, Staged } from "./staged.svelte"

export class TravelQuery {
  travel: ResourceReturn<KeyTravel[]>
  mode: ResourceReturn<MagnetismMode>
  stagedTravel: Staged<KeyTravel[]>
  stagedMode: Staged<MagnetismMode>

  #keyboard = keyboardContext.get()
  #profile = $derived(globalStateContext.get().profile)
  /** Profile the loaded data belongs to (null while loading). */
  #travelProfile: number | null = $state(null)
  #modeProfile: number | null = $state(null)

  /**
   * Right after a profile switch the previous profile's values are still
   * shown; an edit made then would take them as the keyboard's values.
   */
  #ready() {
    const ok =
      this.#travelProfile === this.#profile &&
      this.#modeProfile === this.#profile &&
      !this.travel.loading &&
      !this.mode.loading
    if (!ok) toast.info("Performance settings are still loading; try again.")
    return ok
  }

  /**
   * A preset rewrites every key's values on the keyboard, so it can't be
   * combined with per-key edits in one Apply.
   */
  #exclusive(editing: "preset" | "keys") {
    const other = editing === "preset" ? this.stagedTravel : this.stagedMode
    if (!other.dirty) return true
    toast.info(
      editing === "preset"
        ? "Apply or discard your per-key changes before changing the preset."
        : "Apply or discard the preset change first; it sets new per-key values.",
    )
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
    this.mode = resource(
      () => ({ profile: this.#profile }),
      async (p) => {
        this.#modeProfile = null
        const mode = await this.#keyboard.getMagnetismMode()
        this.#modeProfile = p.profile
        return mode
      },
    )
    const pending = pendingChangesContext.get()
    const { metadata } = this.#keyboard
    const name = (key: number) => metadata.keyNames[String(key)] ?? `key ${key}`
    // the preset first: it rewrites the per-key values on the keyboard
    this.stagedMode = pending.register(
      new Staged(this.mode, {
        label: "Performance",
        perProfile: true,
        describe: describeMode,
        write: async (base, next) => {
          // the profile these edits belong to, before anything is awaited
          const profile = this.#profile
          const fresh = await this.#keyboard.getMagnetismMode()
          await this.#keyboard.setMagnetismMode(
            rebase(base, fresh, next),
            profile,
          )
        },
        // show the per-key values the preset set
        after: () => this.travel.refetch(),
      }),
    )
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

  setRapidTrigger(keys: number[], enabled: boolean) {
    if (keys.length === 0 || !this.#ready() || !this.#exclusive("keys")) return
    const bit = (m: number) =>
      enabled ? m | RAPID_TRIGGER : m & ~RAPID_TRIGGER & 0xff
    this.stagedTravel.stage((current) =>
      current.map((t, i) =>
        keys.includes(i) ? { ...t, mode: bit(t.mode) } : t,
      ),
    )
  }

  set(keys: number[], patch: Partial<Omit<KeyTravel, "mode">>) {
    if (keys.length === 0 || !this.#ready() || !this.#exclusive("keys")) return
    this.stagedTravel.stage((current) =>
      current.map((t, i) => (keys.includes(i) ? { ...t, ...patch } : t)),
    )
  }

  setMode(mode: MagnetismMode) {
    if (!this.#ready() || !this.#exclusive("preset")) return
    this.stagedMode.stage(() => mode)
  }
}

export const travelQueryContext = new Context<TravelQuery>("ajazz-travel-query")
