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

import {
  normalizeLighting,
  type KeyboardOptions,
  type Lighting,
  type SleepTimes,
} from "$lib/ajazz/protocol"
import { keyboardContext } from "$lib/keyboard"
import { Context, resource, type ResourceReturn } from "runed"
import { toast } from "svelte-sonner"
import { globalStateContext } from "../context.svelte"
import {
  describeLighting,
  describeOptions,
  describeSleep,
  mergeLighting,
} from "./changes"
import { keymapQueryContext } from "./keymap-query.svelte"
import {
  pendingChangesContext,
  rebase,
  sameValue,
  Staged,
} from "./staged.svelte"

export class SettingsQuery {
  lighting: ResourceReturn<Lighting>
  sleep: ResourceReturn<SleepTimes>
  options: ResourceReturn<KeyboardOptions>
  stagedLighting: Staged<Lighting>
  stagedSleep: Staged<SleepTimes>
  stagedOptions: Staged<KeyboardOptions>

  #keyboard = keyboardContext.get()
  #profile = $derived(globalStateContext.get().profile)
  #keymapQuery = keymapQueryContext.get()

  constructor() {
    this.lighting = resource(
      () => ({ profile: this.#profile }),
      async (p) => {
        this.lightingProfile = null
        const lighting = await this.#keyboard.getLighting()
        this.lightingProfile = p.profile
        return lighting
      },
    )
    this.sleep = resource(
      () => {},
      () => this.#keyboard.getSleepTimes(),
    )
    this.options = resource(
      () => {},
      () => this.#keyboard.getKeyboardOptions(),
    )
    const pending = pendingChangesContext.get()
    this.stagedLighting = pending.register(
      new Staged(this.lighting, {
        label: "Lighting",
        perProfile: true,
        describe: (base, next) =>
          describeLighting(base, normalizeLighting(next)),
        // the whole effect is one write: only the reviewed edits go on top
        // of what the keyboard has now (it may have changed on the keyboard)
        // normalized again: an effect changed on the keyboard may not store
        // every staged field (e.g. Custom picture forces full brightness)
        merge: (base, fresh, next) =>
          normalizeLighting(
            mergeLighting(base, fresh, normalizeLighting(next)),
          ),
        // an edit the keyboard's new effect can't use stays in the draft, for
        // when the effect changes again
        mergeDraft: mergeLighting,
        write: async (base, next) => {
          // the profile these edits belong to, before anything is awaited
          const profile = this.#profile
          const fresh = await this.#keyboard.getLighting()
          const wanted = normalizeLighting(next)
          const stored = normalizeLighting(mergeLighting(base, fresh, wanted))
          await this.#keyboard.setLighting(stored, profile)
          const keys = Object.keys(wanted) as (keyof Lighting)[]
          const dropped = keys.some(
            (k) =>
              !sameValue(wanted[k], base[k]) &&
              !sameValue(stored[k], wanted[k]),
          )
          if (dropped)
            throw new Error(
              "Lighting: the keyboard's effect was changed meanwhile and can't store every edit; the rest were applied.",
            )
        },
      }),
    )
    this.stagedSleep = pending.register(
      new Staged(this.sleep, {
        label: "Power",
        perProfile: false,
        describe: describeSleep,
        write: async (base, next) =>
          this.#keyboard.setSleepTimes(
            rebase(base, await this.#keyboard.getSleepTimes(), next),
          ),
      }),
    )
    this.stagedOptions = pending.register(
      new Staged(this.options, {
        id: "options",
        label: "Input",
        perProfile: false,
        describe: describeOptions,
        write: async (base, next) =>
          this.#keyboard.setKeyboardOptions(
            rebase(base, await this.#keyboard.getKeyboardOptions(), next),
          ),
        // the Fn layer shown in Remap depends on the OS mode / Fn index;
        // re-read it without losing remaps that are still pending
        after: () => void this.#keymapQuery.staged.refresh(),
      }),
    )
  }

  /** Profile the loaded lighting belongs to (null while loading). */
  lightingProfile: number | null = $state(null)

  /** Whether `lighting` shows the current profile, so it can be edited. */
  get lightingReady() {
    return this.lightingProfile === this.#profile && !this.lighting.loading
  }

  /**
   * Show lighting changed with the keyboard's own Fn shortcuts, keeping
<<<<<<< HEAD
   * unapplied edits. Runs in the background: false if it has to be tried
   * again later.
   */
  async syncLighting(): Promise<boolean> {
    if (!this.#keyboard.online) return false
    if (this.lighting.error !== undefined) {
      // the first read failed: nothing is shown yet
      if (this.lighting.loading || this.stagedLighting.base) return false
      await this.stagedLighting.refresh()
      return this.lighting.error === undefined
    }
    if (!this.lightingReady) return false
    const { dirty } = this.stagedLighting
    const done = await this.stagedLighting.syncProfile(() =>
      this.#keyboard.getLighting(),
    )
=======
   * unapplied edits. Runs in the background: failures are left to the next
   * call.
   */
  async syncLighting() {
    if (!this.#keyboard.online) return
    if (this.lighting.error !== undefined) {
      // the first read failed: nothing is shown yet
      if (!this.lighting.loading && !this.stagedLighting.base)
        await this.stagedLighting.refresh().catch(() => {})
      return
    }
    if (!this.lightingReady) return
    const profile = this.#profile
    const { dirty } = this.stagedLighting
    await this.stagedLighting
      .sync(async () => {
        const fresh = await this.#keyboard.getLighting()
        const known = this.stagedLighting.base ?? this.lighting.current
        if (sameValue(fresh, known)) return undefined
        // another profile's lighting (switched on the keyboard, not noticed
        // yet) isn't a change to this one
        return (await this.#keyboard.getProfile()) === profile
          ? fresh
          : undefined
      })
      .catch(() => {})
>>>>>>> origin/main
    if (dirty && this.stagedLighting.base && !this.stagedLighting.dirty)
      toast.info(
        "The effect set on the keyboard can't use your unapplied lighting change.",
      )
<<<<<<< HEAD
    return done
  }

  /** Same for the sleep times and for OS mode, Fn layer, anti-mistouch. */
  syncSleep() {
    return this.stagedSleep.sync(() => this.#keyboard.getSleepTimes())
  }

  async syncOptions() {
    const fnOf = () => {
      const o = this.stagedOptions.base ?? this.options.current
      return `${o?.os} ${o?.fnIndex}`
    }
    const before = fnOf()
    const done = await this.stagedOptions.sync(() =>
      this.#keyboard.getKeyboardOptions(),
    )
    // Remap shows the Fn layer of the current OS mode / Fn index
    if (fnOf() !== before) await this.#keymapQuery.staged.refresh()
    return done
=======
>>>>>>> origin/main
  }

  setLighting(lighting: Lighting) {
    // an edit built from another profile's values would replace this
    // profile's effect/colour too
    if (!this.lightingReady) {
      toast.info("Lighting is still loading; try again in a moment.")
      return false
    }
    // the draft keeps the user's values (an effect tried in between must not
    // change them); review, write and check use what the effect stores
    return this.stagedLighting.stage(() => lighting)
  }

  setSleep(times: SleepTimes) {
    return this.stagedSleep.stage(() => times)
  }

  setOptions(options: KeyboardOptions) {
    // the Fn layer being edited in Remap belongs to the current OS mode /
    // Fn index; changing them now would make those edits land elsewhere
    const base = this.stagedOptions.base ?? this.options.current
    const fnChanges =
      base && (options.os !== base.os || options.fnIndex !== base.fnIndex)
    if (fnChanges && this.#keymapQuery.hasFnEdits) {
      toast.info(
        "Apply or discard your Fn-layer changes before changing the OS mode or Fn layer.",
      )
      return false
    }
    return this.stagedOptions.stage(() => options)
  }
}

export const settingsQueryContext = new Context<SettingsQuery>(
  "ajazz-settings-query",
)
