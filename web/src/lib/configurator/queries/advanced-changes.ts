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
/** Pure helpers for staged edits to the advanced keys. */

import type { AdvancedKey, AdvancedKeys } from "$lib/ajazz/advanced"
import type { Keycode } from "$lib/ajazz/protocol"
import type { KeyName } from "./changes"
import { sameValue } from "./staged.svelte"

/** The key `key` forms a Snap Tap pair with, if both point at each other. */
export function snapPartner(all: AdvancedKeys, key: number): number | null {
  const a = all[key]
  if (a?.type !== "snap") return null
  const b = all[a.partner]
  return b?.type === "snap" && b.partner === key ? a.partner : null
}

/**
 * `all` with `key` set to `next`. Snap Tap always covers two keys: both are
 * set, and a pair that loses one key is broken up.
 */
export function withAdvancedKey(
  all: AdvancedKeys,
  key: number,
  next: AdvancedKey | null,
): AdvancedKeys {
  const out = [...all]
  const clear = (k: number) => {
    const partner = snapPartner(out, k)
    if (partner !== null) out[partner] = null
    out[k] = null
  }
  clear(key)
  if (next?.type === "snap") {
    if (next.partner === key) return [...all]
    clear(next.partner)
    out[next.partner] = { type: "snap", partner: key }
  }
  out[key] = next
  return out
}

/** The keys whose entry differs, with what they become. */
export const advancedWrites = (base: AdvancedKeys, next: AdvancedKeys) =>
  next.flatMap((a, key) =>
    sameValue(a, base[key] ?? null) ? [] : [{ key, next: a }],
  )

/**
 * Edited keys on top of `fresh`, each as a whole: half of one mode's settings
 * mixed with another's would mean something else.
 */
export function mergeAdvanced(
  base: AdvancedKeys,
  fresh: AdvancedKeys,
  next: AdvancedKeys,
): AdvancedKeys {
  let out = [...fresh]
  // through withAdvancedKey, so pairs made meanwhile are broken up properly
  for (const { key, next: a } of advancedWrites(base, next))
    if (!sameValue(out[key], a)) out = withAdvancedKey(out, key, a)
  return out
}

export function describeAdvancedKey(
  a: AdvancedKey | null,
  name: KeyName,
  keycodeName: (keycode: Keycode) => string,
): string {
  if (a === null) return "normal key"
  switch (a.type) {
    case "snap":
      return `Snap Tap with ${name(a.partner)}`
    case "modTap":
      return `Mod-Tap (tap ${keycodeName(a.tap)}, hold ${keycodeName(a.hold)}, ${a.time} ms)`
    case "toggle":
      return `${a.repeat ? "Repeat" : "Hold"} toggle (${keycodeName(a.keycode)})`
    case "other":
      return `mode ${a.mode}`
  }
}

/** One line per changed key; the two keys of a new or removed pair share one. */
export function describeAdvanced(
  base: AdvancedKeys,
  next: AdvancedKeys,
  name: KeyName,
  keycodeName: (keycode: Keycode) => string,
): string[] {
  const label = (a: AdvancedKey | null) =>
    describeAdvancedKey(a, name, keycodeName)
  const changed = advancedWrites(base, next).map((w) => w.key)
  const lines: string[] = []
  const done: number[] = []
  for (const key of changed) {
    if (done.includes(key)) continue
    const made = snapPartner(next, key)
    const removed = snapPartner(base, key)
    if (made !== null && !base[key] && !base[made]) {
      done.push(made)
      lines.push(`${name(key)} + ${name(made)}: Snap Tap pair`)
    } else if (removed !== null && !next[key] && !next[removed]) {
      done.push(removed)
      lines.push(`${name(key)} + ${name(removed)}: Snap Tap pair removed`)
    } else
      lines.push(
        `${name(key)}: ${label(base[key] ?? null)} → ${label(next[key])}`,
      )
  }
  return lines
}
