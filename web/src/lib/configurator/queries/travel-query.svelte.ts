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
import { globalStateContext } from "../context.svelte"
import { describeMode, describeTravel, travelWrites } from "./changes"
import { pendingChangesContext, Staged } from "./staged.svelte"

export class TravelQuery {
  travel: ResourceReturn<KeyTravel[]>
  mode: ResourceReturn<MagnetismMode>
  stagedTravel: Staged<KeyTravel[]>
  stagedMode: Staged<MagnetismMode>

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
    const pending = pendingChangesContext.get()
    const { metadata } = this.#keyboard
    const name = (key: number) => metadata.keyNames[String(key)] ?? `key ${key}`
    // the preset first: it rewrites the per-key values on the keyboard
    this.stagedMode = pending.register(
      new Staged(this.mode, {
        label: "Performance",
        perProfile: true,
        describe: describeMode,
        write: (_, next) =>
          this.#keyboard.setMagnetismMode(next, this.#profile),
        // show the preset's per-key values (unless per-key edits follow)
        after: () => {
          if (!this.stagedTravel.dirty) this.travel.refetch()
        },
      }),
    )
    this.stagedTravel = pending.register(
      new Staged(this.travel, {
        label: "Performance",
        perProfile: true,
        describe: (base, next) => describeTravel(base, next, name),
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
    if (keys.length === 0) return
    const bit = (m: number) =>
      enabled ? m | RAPID_TRIGGER : m & ~RAPID_TRIGGER & 0xff
    this.stagedTravel.stage((current) =>
      current.map((t, i) =>
        keys.includes(i) ? { ...t, mode: bit(t.mode) } : t,
      ),
    )
  }

  set(keys: number[], patch: Partial<Omit<KeyTravel, "mode">>) {
    if (keys.length === 0) return
    this.stagedTravel.stage((current) =>
      current.map((t, i) => (keys.includes(i) ? { ...t, ...patch } : t)),
    )
  }

  setMode(mode: MagnetismMode) {
    this.stagedMode.stage(() => mode)
  }
}

export const travelQueryContext = new Context<TravelQuery>("ajazz-travel-query")
