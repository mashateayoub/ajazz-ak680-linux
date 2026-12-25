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
/** Pure helpers for recording macros and for staged edits to them. */

import { MACRO_MAX_DELAY, type Macro, type MacroEvent } from "$lib/ajazz/macros"
import { sameValue } from "./staged.svelte"

/** null = empty; "unknown" = made elsewhere, can't be shown or edited. */
export type MacroSlot = Macro | null | "unknown"

export const macroWrites = (base: MacroSlot[], next: MacroSlot[]) =>
  next.flatMap((macro, index) =>
    macro === "unknown" || sameValue(macro, base[index])
      ? []
      : [{ index, macro }],
  )

/** Time one playthrough takes, ms. */
export const macroDuration = (macro: Macro) =>
  macro.events.reduce((ms, e) => ms + e.delay, 0)

const steps = (n: number) => `${n} step${n === 1 ? "" : "s"}`

export function describeMacros(base: MacroSlot[], next: MacroSlot[]) {
  return macroWrites(base, next).map(({ index, macro }) => {
    const was = base[index]
    const name = `Macro ${index + 1}`
    if (macro === null) return `${name}: deleted`
    const now = steps(macro.events.length)
    if (was === null) return `${name}: new, ${now}`
    if (was === "unknown") return `${name}: replaced, ${now}`
    const parts: string[] = []
    if (was.repeat !== macro.repeat)
      parts.push(`played ${was.repeat} → ${macro.repeat} times`)
    if (!sameValue(was.events, macro.events)) parts.push(`changed, ${now}`)
    return `${name}: ${parts.join("; ")}`
  })
}

/** Shortest pause that is recorded between two events, ms. */
const MIN_GAP = 1
/** Pause after the last event, which matters when the macro repeats. */
const LAST_GAP = 10

export type RecordedKey =
  { type: "key"; usage: number } | { type: "button"; button: number }

/**
 * Turns key presses into macro events. The pause after an event is known only
 * when the next one arrives; `finish` closes the recording and releases keys
 * that are still held, so a macro can't leave a key stuck.
 */
export class MacroRecorder {
  events: MacroEvent[] = []
  #last: number | null = null
  #held: RecordedKey[] = []

  /** `delay`: the same pause after every event instead of the real timing. */
  constructor(readonly delay: number | null = null) {}

  /** False if it was ignored (key repeat, a release without its press). */
  record(key: RecordedKey, down: boolean, time: number): boolean {
    const held = this.#held.some((k) => sameValue(k, key))
    if (held === down) return false
    this.#held = down
      ? [...this.#held, key]
      : this.#held.filter((k) => !sameValue(k, key))
    this.#closeLast(time)
    this.events.push({ ...key, down, delay: this.delay ?? MIN_GAP })
    this.#last = time
    return true
  }

  finish(time: number): MacroEvent[] {
    for (const key of [...this.#held].reverse()) this.record(key, false, time)
    const last = this.events.at(-1)
    if (last && this.delay === null) last.delay = LAST_GAP
    return this.events
  }

  #closeLast(time: number) {
    const last = this.events.at(-1)
    if (!last || this.#last === null || this.delay !== null) return
    let rest = Math.max(MIN_GAP, Math.round(time - this.#last))
    last.delay = Math.min(MACRO_MAX_DELAY, rest)
    // longer than one event can hold: the rest as pauses of their own
    while ((rest -= MACRO_MAX_DELAY) > 0)
      this.events.push({
        type: "pause",
        delay: Math.min(MACRO_MAX_DELAY, rest),
      })
  }
}
