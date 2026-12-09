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
import { keyboardContext, type FnContext } from "$lib/keyboard"
import { getKeycodeMetadata, isProtectedKeycode } from "$lib/keycodes"
import { Context, resource, type ResourceReturn } from "runed"
import { toast } from "svelte-sonner"
import { globalStateContext } from "../context.svelte"
import { describeKeymap, keymapWrites } from "./changes"
import { pendingChangesContext, Staged } from "./staged.svelte"

export class KeymapQuery {
  /** [base layer, Fn layer], one keycode per matrix slot */
  keymap: ResourceReturn<Keycode[][]>
  staged: Staged<Keycode[][]>

  #keyboard = keyboardContext.get()
  #profile = $derived(globalStateContext.get().profile)

  /** OS mode / Fn index of the loaded Fn layer. */
  #fn: FnContext | undefined

  /** Profile the loaded keymap belongs to (null while loading). */
  loadedProfile: number | null = $state(null)

  constructor() {
    this.keymap = resource(
      () => ({ profile: this.#profile }),
      async (p) => {
        this.loadedProfile = null
        // read the OS mode once and use it for both the Fn read and later writes
        const options = await this.#keyboard.getKeyboardOptions()
        const fn: FnContext = { os: options.os, fnIndex: options.fnIndex }
        const keymap = await this.#keyboard.getKeymap({ ...p, fn })
        this.#fn = fn
        this.loadedProfile = p.profile
        return keymap
      },
    )
    const { metadata } = this.#keyboard
    this.staged = pendingChangesContext.get().register(
      new Staged(this.keymap, {
        label: "Remap",
        perProfile: true,
        describe: (base, next) =>
          describeKeymap(
            base,
            next,
            (key) => metadata.keyNames[String(key)] ?? `key ${key}`,
            (keycode) => getKeycodeMetadata(keycode).name,
          ),
        write: async (base, next) => {
          const profile = this.#profile
          const fn = this.#fn
          if ((await this.#keyboard.getProfile()) !== profile)
            throw new Error(
              "The keyboard switched profile; nothing was written.",
            )
          for (const c of keymapWrites(base, next)) {
            if (this.#profile !== profile)
              throw new Error("Profile changed during the update; stopped.")
            await this.#keyboard.setKey({ ...c, profile, fn })
          }
        },
      }),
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

  /** Returns true if the change was staged. */
  set(params: { layer: number; key: number; keycode: Keycode }): boolean {
    const { layer, key, keycode } = params
    if (!this.#ready()) return false
    const existing = this.keymap.current?.[layer]?.[key]
    if (existing !== undefined && isProtectedKeycode(existing)) {
      toast.error(
        "This key has a binding made in the official app (macro, lighting or connection key); change it there.",
      )
      return false
    }
    return this.staged.stage((current) => {
      const ret = current.map((row) => [...row])
      ret[layer][key] = keycode
      return ret
    })
  }

  /**
   * Several keys at once (staged like single keys); bindings made in the
   * official app are kept.
   */
  setMany(changes: { layer: number; key: number; keycode: Keycode }[]) {
    if (!this.#ready()) return
    // keep bindings made in the official app
    changes = changes.filter(
      ({ layer, key }) =>
        !isProtectedKeycode(this.keymap.current?.[layer]?.[key] ?? 0),
    )
    if (changes.length === 0) return
    this.staged.stage((current) => {
      const ret = current.map((row) => [...row])
      for (const { layer, key, keycode } of changes) ret[layer][key] = keycode
      return ret
    })
  }
}

export const keymapQueryContext = new Context<KeymapQuery>("ajazz-keymap-query")
