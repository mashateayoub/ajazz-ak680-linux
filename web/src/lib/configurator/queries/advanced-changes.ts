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

import {
  DksAction,
  holdsAfter,
  type AdvancedKey,
  type AdvancedKeys,
  type DksStages,
} from "$lib/ajazz/advanced"
import { KC_NONE, type Keycode } from "$lib/ajazz/protocol"
import { displayTravel } from "$lib/distance"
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

const STAGE_NAMES = ["press", "bottom", "lift", "release"]

/** e.g. "held press–release" or "tap bottom, tap release" */
export function describeStages(stages: DksStages) {
  const parts: string[] = []
  for (let i = 0; i < stages.length; i++) {
    if (holdsAfter(stages, i)) {
      const from = i
      while (stages[i] === DksAction.HOLD_ON && holdsAfter(stages, i + 1)) i++
      parts.push(`held ${STAGE_NAMES[from]}–${STAGE_NAMES[i + 1]}`)
      // the stage it ends at can still have a tap or another hold
    } else if (stages[i] === DksAction.TAP) parts.push(`tap ${STAGE_NAMES[i]}`)
  }
  return parts.join(", ") || "nothing"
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
    case "dks": {
      const used = a.bindings
        .filter((b) => b.keycode !== KC_NONE)
        .map((b) => `${keycodeName(b.keycode)}: ${describeStages(b.stages)}`)
      return `Dynamic Keystroke from ${displayTravel(a.start)} mm (${used.join("; ") || "no keys"})`
    }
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
