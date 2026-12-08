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

import type { Keycode } from "$lib/ajazz/protocol"
import { keyboardContext } from "$lib/keyboard"
import { isProtectedKeycode } from "$lib/keycodes"
import { Context, resource, type ResourceReturn } from "runed"
import { toast } from "svelte-sonner"
import { optimisticUpdate } from "."
import { globalStateContext } from "../context.svelte"

export class KeymapQuery {
  /** [base layer, Fn layer], one keycode per matrix slot */
  keymap: ResourceReturn<Keycode[][]>

  #keyboard = keyboardContext.get()
  #profile = $derived(globalStateContext.get().profile)

  /** Profile the loaded keymap belongs to (null while loading). */
  loadedProfile: number | null = $state(null)

  constructor() {
    this.keymap = resource(
      () => ({ profile: this.#profile }),
      async (p) => {
        this.loadedProfile = null
        const keymap = await this.#keyboard.getKeymap(p)
        this.loadedProfile = p.profile
        return keymap
      },
    )
  }

  /**
   * Edits must be checked against the keymap of the profile being written;
   * right after a profile switch the old profile's data is still shown.
   */
  #ready() {
    if (this.loadedProfile === this.#profile && !this.keymap.loading)
      return true
    toast.info("The keymap is still loading; try again in a moment.")
    return false
  }

  async set(params: { layer: number; key: number; keycode: Keycode }) {
    const { layer, key, keycode } = params
    if (!this.#ready()) return
    const existing = this.keymap.current?.[layer]?.[key]
    if (existing !== undefined && isProtectedKeycode(existing)) {
      toast.error(
        "This key has a binding made in the official app (macro, lighting or connection key); change it there.",
      )
      return
    }
    const profile = this.#profile
    await optimisticUpdate({
      resource: this.keymap,
      optimisticFn: (current) => {
        const ret = current.map((row) => [...row])
        ret[layer][key] = keycode
        return ret
      },
      updateFn: () => this.#keyboard.setKey({ ...params, profile }),
    })
  }

  /**
   * Several keys, one re-read at the end. All writes go to the profile shown
   * when the call started; it stops if the keyboard switches profile meanwhile.
   */
  async setMany(changes: { layer: number; key: number; keycode: Keycode }[]) {
    if (!this.#ready()) return
    // keep bindings made in the official app
    changes = changes.filter(
      ({ layer, key }) =>
        !isProtectedKeycode(this.keymap.current?.[layer]?.[key] ?? 0),
    )
    if (changes.length === 0) return
    const profile = this.#profile
    await optimisticUpdate({
      resource: this.keymap,
      optimisticFn: (current) => {
        const ret = current.map((row) => [...row])
        for (const { layer, key, keycode } of changes) ret[layer][key] = keycode
        return ret
      },
      updateFn: async () => {
        if ((await this.#keyboard.getProfile()) !== profile) {
          throw new Error("The keyboard switched profile; nothing was written.")
        }
        for (const c of changes) {
          if (this.#profile !== profile) {
            throw new Error("Profile changed during the update; stopped.")
          }
          await this.#keyboard.setKey({ ...c, profile })
        }
      },
    })
  }
}

export const keymapQueryContext = new Context<KeymapQuery>("ajazz-keymap-query")
