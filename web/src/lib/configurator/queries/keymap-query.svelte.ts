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

import type { KeyboardOptions, Keycode } from "$lib/ajazz/protocol"
import { keyboardContext, LAYER_BASE, type FnContext } from "$lib/keyboard"
import { getKeycodeMetadata, isProtectedKeycode } from "$lib/keycodes"
import { Context, resource, type ResourceReturn } from "runed"
import { toast } from "svelte-sonner"
import { globalStateContext } from "../context.svelte"
import { describeKeymap, keymapWrites } from "./changes"
import { pendingChangesContext, rebase, Staged } from "./staged.svelte"

export class KeymapQuery {
  /** [base layer, Fn layer], one keycode per matrix slot */
  keymap: ResourceReturn<Keycode[][]>
  staged: Staged<Keycode[][]>

  #keyboard = keyboardContext.get()
  #profile = $derived(globalStateContext.get().profile)
  #pending = pendingChangesContext.get()

  /** OS mode / Fn index of the loaded Fn layer. */
  #fn: FnContext | undefined
  /** ... and of the layer the last Apply wrote to. */
  #writeFn: FnContext | undefined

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
    this.staged = this.#pending.register(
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
        // Base edits that did not land stay pending. Fn edits belong to the
        // OS mode / Fn index they were made for: if the re-read found
        // another Fn layer, they are dropped.
        merge: (base, fresh, next) => {
          const sameFn =
            this.#fn?.os === this.#writeFn?.os &&
            this.#fn?.fnIndex === this.#writeFn?.fnIndex
          return fresh.map((row, layer) =>
            layer === LAYER_BASE || sameFn
              ? rebase(base[layer], row, next[layer])
              : row,
          )
        },
        write: async (base, next) => {
          const profile = this.#profile
          const fn = this.#fn
          this.#writeFn = fn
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

  /** Staged edits include Fn-layer keys. */
  get hasFnEdits() {
    const { base } = this.staged
    const next = this.keymap.current
    if (!this.staged.dirty || !base || !next) return false
    return keymapWrites(base, next).some((w) => w.layer !== LAYER_BASE)
  }

  /**
   * The loaded Fn layer belongs to the keyboard's current OS mode / Fn index;
   * with a change to those pending, an Fn edit would land on another layer.
   */
  #fnLayerPending(layers: number[]) {
    if (layers.every((l) => l === LAYER_BASE)) return false
    const options = this.#pending.find<KeyboardOptions>("options")
    const base = options?.base
    const next = options?.resource.current
    if (!options?.dirty || !base || !next) return false
    if (base.os === next.os && base.fnIndex === next.fnIndex) return false
    toast.info(
      "Apply or discard the OS mode / Fn layer change in Settings before editing the Fn layer.",
    )
    return true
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
    if (!this.#ready() || this.#fnLayerPending([layer])) return false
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
    if (!this.#ready() || this.#fnLayerPending(changes.map((c) => c.layer)))
      return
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
