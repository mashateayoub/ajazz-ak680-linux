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
import { MACRO_SLOTS, UnknownMacroError, type Macro } from "$lib/ajazz/macros"
import { keyboardContext } from "$lib/keyboard"
import { Context, resource, type ResourceReturn } from "runed"
import { toast } from "svelte-sonner"
import { describeMacros, macroWrites, type MacroSlot } from "./macro-changes"
import { pendingChangesContext, sameValue, Staged } from "./staged.svelte"

/** The keyboard's macro slots; all profiles share them. */
export class MacroQuery {
  macros: ResourceReturn<MacroSlot[]>
  staged: Staged<MacroSlot[]>
  /** Set when the macros are first needed: reading all slots takes seconds. */
  wanted = $state(false)
  /** Slots read so far while loading. */
  progress = $state(0)

  #keyboard = keyboardContext.get()

  constructor() {
    this.macros = resource(
      () => this.wanted,
      async () => {
        this.progress = 0
        const slots: MacroSlot[] = []
        for (let i = 0; i < MACRO_SLOTS; i++) {
          try {
            slots.push(await this.#keyboard.getMacro(i))
          } catch (err) {
            // made elsewhere with something this app doesn't know: leave it
            if (!(err instanceof UnknownMacroError)) throw err
            slots.push("unknown")
          }
          this.progress = i + 1
        }
        return slots
      },
      { lazy: true },
    )
    this.staged = pendingChangesContext.get().register(
      new Staged(this.macros, {
        label: "Macros",
        perProfile: false,
        describe: describeMacros,
        // slot by slot: half of one macro and half of another make no sense
        merge: (base, fresh, next) =>
          fresh.map((f, i) => (sameValue(base[i], next[i]) ? f : next[i])),
        write: async (base, next) => {
          for (const { index, macro } of macroWrites(base, next))
            await this.#keyboard.setMacro(index, macro)
        },
      }),
    )
  }

  /** Returns true if the change was staged. */
  set(index: number, macro: Macro | null): boolean {
    if (this.macros.current === undefined || this.macros.loading) {
      if (this.macros.error !== undefined && !this.macros.loading)
        void this.staged.refresh()
      toast.info("The macros are still loading; try again in a moment.")
      return false
    }
    return this.staged.stage((current) =>
      current.map((m, i) => (i === index ? macro : m)),
    )
  }
}

export const macroQueryContext = new Context<MacroQuery>("ajazz-macro-query")
