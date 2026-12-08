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
import { Context, resource, type ResourceReturn } from "runed"
import { optimisticUpdate } from "."
import { globalStateContext } from "../context.svelte"

export class KeymapQuery {
  /** [base layer, Fn layer], one keycode per matrix slot */
  keymap: ResourceReturn<Keycode[][]>

  #keyboard = keyboardContext.get()
  #profile = $derived(globalStateContext.get().profile)

  constructor() {
    this.keymap = resource(
      () => ({ profile: this.#profile }),
      (p) => this.#keyboard.getKeymap(p),
    )
  }

  async set(params: { layer: number; key: number; keycode: Keycode }) {
    const { layer, key, keycode } = params
    await optimisticUpdate({
      resource: this.keymap,
      optimisticFn: (current) => {
        const ret = current.map((row) => [...row])
        ret[layer][key] = keycode
        return ret
      },
      updateFn: () =>
        this.#keyboard.setKey({ ...params, profile: this.#profile }),
    })
  }

  /** Several keys, one re-read at the end. */
  async setMany(changes: { layer: number; key: number; keycode: Keycode }[]) {
    if (changes.length === 0) return
    await optimisticUpdate({
      resource: this.keymap,
      optimisticFn: (current) => {
        const ret = current.map((row) => [...row])
        for (const { layer, key, keycode } of changes) ret[layer][key] = keycode
        return ret
      },
      updateFn: async () => {
        for (const c of changes)
          await this.#keyboard.setKey({ ...c, profile: this.#profile })
      },
    })
  }
}

export const keymapQueryContext = new Context<KeymapQuery>("ajazz-keymap-query")
