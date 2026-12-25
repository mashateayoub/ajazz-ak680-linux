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
import type { AdvancedKey, AdvancedKeys } from "$lib/ajazz/advanced"
import { decodeMacroKeycode } from "$lib/ajazz/macros"
import { KC_FN, type Keycode } from "$lib/ajazz/protocol"
import { keyboardContext, LAYER_BASE } from "$lib/keyboard"
import { getKeycodeMetadata, isProtectedKeycode } from "$lib/keycodes"
import { Context, resource, type ResourceReturn } from "runed"
import { toast } from "svelte-sonner"
import { globalStateContext } from "../context.svelte"
import {
  advancedWrites,
  describeAdvanced,
  mergeAdvanced,
  withAdvancedKey,
} from "./advanced-changes"
import { keymapQueryContext } from "./keymap-query.svelte"
import { pendingChangesContext, sameValue, Staged } from "./staged.svelte"
import { travelQueryContext } from "./travel-query.svelte"

/** Snap Tap, mod-tap and toggle keys of the active profile. */
export class AdvancedQuery {
  keys: ResourceReturn<AdvancedKeys>
  staged: Staged<AdvancedKeys>

  #keyboard = keyboardContext.get()
  #profile = $derived(globalStateContext.get().profile)
  #keymapQuery = keymapQueryContext.get()
  #travelQuery = travelQueryContext.get()
  #loadedProfile: number | null = $state(null)

  constructor() {
    this.keys = resource(
      () => ({ profile: this.#profile }),
      async ({ profile }) => {
        this.#loadedProfile = null
        const keys = await this.#keyboard.getAdvancedKeys(profile)
        this.#loadedProfile = profile
        return keys
      },
    )
    this.staged = pendingChangesContext.get().register(
      new Staged(this.keys, {
        id: "advanced",
        label: "Advanced keys",
        perProfile: true,
        describe: (base, next) =>
          describeAdvanced(
            base,
            next,
            (key) => this.name(key),
            (keycode) => getKeycodeMetadata(keycode).name,
          ),
        merge: mergeAdvanced,
        write: (base, next) =>
          this.#keyboard.setAdvancedKeys(
            this.#profile,
            advancedWrites(base, next),
          ),
        // the modes are part of the travel settings, the keycodes of the keymap
        after: () => {
          void this.#keymapQuery.staged.refresh().catch(() => {})
          void this.#travelQuery.stagedTravel.refresh().catch(() => {})
        },
      }),
    )
  }

  name(key: number) {
    return this.#keyboard.metadata.keyNames[String(key)] ?? `key ${key}`
  }

  /** What `key` types now, as the start for a mode that needs a keycode. */
  binding(key: number): Keycode {
    return (
      this.#keymapQuery.keymap.current?.[LAYER_BASE][key] ??
      this.#keyboard.metadata.defaultMatrix[key]
    )
  }

  /** Why `key` can't be given its own keycodes, or null. */
  #blocked(key: number, current: AdvancedKeys): string | null {
    const { keymap, staged, loadedProfile } = this.#keymapQuery
    const now = keymap.current?.[LAYER_BASE][key]
    if (now === undefined || loadedProfile !== this.#profile)
      return "The keymap is still loading; try again in a moment."
    // the mode replaces the binding: an unapplied remap of it would be lost
    if (staged.base && staged.base[LAYER_BASE][key] !== now)
      return `Apply or discard the remap of ${this.name(key)} first.`
    const a = current[key]
    if (a !== null && a.type !== "snap") return null
    if (now === KC_FN) return "The Fn key can't be an advanced key."
    if (decodeMacroKeycode(now))
      return `${this.name(key)} plays a macro; remove that in Macros first.`
    if (isProtectedKeycode(now))
      return `${this.name(key)} has a binding made in the official app (lighting or connection key); change it there.`
    return null
  }

  /** Returns true if the change was staged. */
  set(key: number, next: AdvancedKey | null): boolean {
    const current = this.keys.current
    if (
      current === undefined ||
      this.keys.loading ||
      this.#loadedProfile !== this.#profile
    ) {
      // a read failed (keyboard asleep): try again rather than stay stuck
      if (this.keys.error !== undefined && !this.keys.loading)
        void this.staged.refresh()
      toast.info("The advanced keys are still loading; try again in a moment.")
      return false
    }
    const after = withAdvancedKey(current, key, next)
    for (const { key: k } of advancedWrites(current, after)) {
      const layers = (a: AdvancedKey | null) => a !== null && a.type !== "snap"
      if (!layers(current[k]) && !layers(after[k])) continue
      const reason = this.#blocked(k, current)
      if (reason) {
        toast.info(reason)
        return false
      }
    }
    if (sameValue(current, after)) return true
    return this.staged.stage(() => after)
  }
}

export const advancedQueryContext = new Context<AdvancedQuery>(
  "ajazz-advanced-query",
)
