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

/** Pure diffs between the keyboard's settings and staged edits. */

import type { KeyTravel } from "$lib/ajazz/device"
import {
  LIGHT_EFFECTS,
  RAPID_TRIGGER,
  type KeyboardOptions,
  type Keycode,
  type Lighting,
  type MagnetismMode,
  type SleepTimes,
} from "$lib/ajazz/protocol"
import { displayTravel } from "$lib/distance"
import { rebase, sameValue } from "./staged.svelte"

export type KeyName = (key: number) => string

const MAX_NAMES = 6

/** "W, A, S, D" or "W, A, S, D, Q, E +3 more" */
export function keyList(keys: number[], name: KeyName) {
  const shown = keys.slice(0, MAX_NAMES).map(name).join(", ")
  return keys.length > MAX_NAMES
    ? `${shown} +${keys.length - MAX_NAMES} more`
    : shown
}

/** Group items by a string key, keeping first-seen order. */
function groupBy<T>(items: T[], keyOf: (item: T) => string) {
  const groups = new Map<string, T[]>()
  for (const item of items) {
    const k = keyOf(item)
    const group = groups.get(k)
    if (group) group.push(item)
    else groups.set(k, [item])
  }
  return [...groups.values()]
}

// ---- performance ----------------------------------------------------------

export const TRAVEL_FIELDS = [
  ["actuation", "Actuation"],
  ["release", "Release point"],
  ["rtPress", "Press sensitivity"],
  ["rtRelease", "Release sensitivity"],
  ["deadZone", "Bottom dead zone"],
] as const satisfies [keyof KeyTravel, string][]

type TravelField = (typeof TRAVEL_FIELDS)[number][0]

export type TravelWrite =
  | { kind: "value"; field: TravelField; value: number; keys: number[] }
  | { kind: "rapidTrigger"; enabled: boolean; keys: number[] }

const rt = (t: KeyTravel) => (t.mode & RAPID_TRIGGER) !== 0

/** The fewest writes that turn `base` into `next`: one per field and value. */
export function travelWrites(base: KeyTravel[], next: KeyTravel[]) {
  const writes: TravelWrite[] = []
  const keys = next.map((_, i) => i)
  for (const [field] of TRAVEL_FIELDS) {
    const changed = keys.filter((k) => base[k]?.[field] !== next[k][field])
    for (const group of groupBy(changed, (k) => String(next[k][field])))
      writes.push({
        kind: "value",
        field,
        value: next[group[0]][field],
        keys: group,
      })
  }
  const toggled = keys.filter((k) => base[k] && rt(base[k]) !== rt(next[k]))
  for (const group of groupBy(toggled, (k) => String(rt(next[k]))))
    writes.push({
      kind: "rapidTrigger",
      enabled: rt(next[group[0]]),
      keys: group,
    })
  return writes
}

export function describeTravel(
  base: KeyTravel[],
  next: KeyTravel[],
  name: KeyName,
): string[] {
  const lines: string[] = []
  const keys = next.map((_, i) => i)
  for (const [field, label] of TRAVEL_FIELDS) {
    const changed = keys.filter((k) => base[k]?.[field] !== next[k][field])
    for (const group of groupBy(
      changed,
      (k) => `${base[k][field]}>${next[k][field]}`,
    )) {
      const from = displayTravel(base[group[0]][field])
      const to = displayTravel(next[group[0]][field])
      lines.push(`${label} · ${keyList(group, name)}: ${from} → ${to} mm`)
    }
  }
  const toggled = keys.filter((k) => base[k] && rt(base[k]) !== rt(next[k]))
  for (const group of groupBy(toggled, (k) => String(rt(next[k]))))
    lines.push(
      `Rapid Trigger ${rt(next[group[0]]) ? "on" : "off"} · ${keyList(group, name)}`,
    )
  return lines
}

export const PRESET_NAMES: Record<MagnetismMode["preset"], string> = {
  comfort: "Comfort",
  sensitive: "Sensitive",
  gaming: "Gaming",
  custom: "Custom",
}

export function describeMode(base: MagnetismMode, next: MagnetismMode) {
  const lines: string[] = []
  if (base.preset !== next.preset)
    lines.push(
      `Preset: ${PRESET_NAMES[base.preset]} → ${PRESET_NAMES[next.preset]}`,
    )
  if (base.gamepadEnabled !== next.gamepadEnabled)
    lines.push(`Gamepad mode ${next.gamepadEnabled ? "on" : "off"}`)
  if (base.keyboardDisabled !== next.keyboardDisabled)
    lines.push(`Keyboard output ${next.keyboardDisabled ? "off" : "on"}`)
  return lines
}

// ---- remap ------------------------------------------------------------------

export type KeymapWrite = { layer: number; key: number; keycode: Keycode }

const LAYER_NAMES = ["Base", "Fn"]

export function keymapWrites(base: Keycode[][], next: Keycode[][]) {
  const writes: KeymapWrite[] = []
  next.forEach((row, layer) =>
    row.forEach((keycode, key) => {
      if (base[layer]?.[key] !== keycode) writes.push({ layer, key, keycode })
    }),
  )
  return writes
}

export function describeKeymap(
  base: Keycode[][],
  next: Keycode[][],
  name: KeyName,
  keycodeName: (keycode: Keycode) => string,
) {
  return keymapWrites(base, next).map(
    ({ layer, key, keycode }) =>
      `${LAYER_NAMES[layer] ?? `Layer ${layer}`} · ${name(key)}: ${keycodeName(base[layer][key])} → ${keycodeName(keycode)}`,
  )
}

// ---- lighting and settings --------------------------------------------------

const effectName = (mode: number) =>
  LIGHT_EFFECTS.find((e) => e.mode === mode)?.name ?? `Effect ${mode}`
const hex = (rgb: number[]) =>
  "#" +
  rgb
    .map((c) => c.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase()

export function describeLighting(base: Lighting, next: Lighting) {
  const lines: string[] = []
  if (base.mode !== next.mode)
    lines.push(`Effect: ${effectName(base.mode)} → ${effectName(next.mode)}`)
  if (base.option !== next.option)
    lines.push(`Option: ${base.option + 1} → ${next.option + 1}`)
  if (base.brightness !== next.brightness)
    lines.push(`Brightness: ${base.brightness} → ${next.brightness}`)
  if (base.speed !== next.speed)
    lines.push(`Speed: ${base.speed} → ${next.speed}`)
  if (base.rainbow !== next.rainbow)
    lines.push(`Rainbow ${next.rainbow ? "on" : "off"}`)
  if (hex(base.rgb) !== hex(next.rgb))
    lines.push(`Colour: ${hex(base.rgb)} → ${hex(next.rgb)}`)
  return lines
}

const duration = (s: number) =>
  s === 0 ? "never" : s % 60 === 0 ? `${s / 60} min` : `${s} s`

const SLEEP_NAMES: Record<keyof SleepTimes, string> = {
  bluetooth: "Bluetooth sleep",
  wireless: "2.4 GHz sleep",
  bluetoothDeep: "Bluetooth deep sleep",
  wirelessDeep: "2.4 GHz deep sleep",
}

export function describeSleep(base: SleepTimes, next: SleepTimes) {
  return (Object.keys(SLEEP_NAMES) as (keyof SleepTimes)[])
    .filter((k) => base[k] !== next[k])
    .map(
      (k) => `${SLEEP_NAMES[k]}: ${duration(base[k])} → ${duration(next[k])}`,
    )
}

export function describeOptions(base: KeyboardOptions, next: KeyboardOptions) {
  const lines: string[] = []
  if (base.os !== next.os) lines.push(`OS mode: ${base.os} → ${next.os}`)
  if (base.fnIndex !== next.fnIndex)
    lines.push(`Fn layer: ${base.fnIndex + 1} → ${next.fnIndex + 1}`)
  if (base.antiTouch !== next.antiTouch)
    lines.push(`Anti-touch ${next.antiTouch ? "on" : "off"}`)
  if (base.rtStability !== next.rtStability)
    lines.push(`RT stability: ${base.rtStability} → ${next.rtStability}`)
  return lines
}

// ---- three-way merges -------------------------------------------------------

/** Per key: the values the user edited on top of `fresh`; only the Rapid
 * Trigger bit of the mode byte is the user's, the other bits stay `fresh`'s. */
export function mergeTravel(
  base: KeyTravel[],
  fresh: KeyTravel[],
  next: KeyTravel[],
): KeyTravel[] {
  return fresh.map((f, i) => {
    const b = base[i]
    const n = next[i]
    if (!b || !n) return f
    const merged = rebase(b, f, n)
    const rtEdited = rt(b) !== rt(n)
    return {
      ...merged,
      mode: rtEdited
        ? (f.mode & ~RAPID_TRIGGER) | (n.mode & RAPID_TRIGGER)
        : f.mode,
    }
  })
}

/** Lighting field by field, but the colour is one value, not three. */
export function mergeLighting(base: Lighting, fresh: Lighting, next: Lighting) {
  const merged = {
    ...rebase(base, fresh, next),
    rgb: sameValue(base.rgb, next.rgb) ? fresh.rgb : next.rgb,
  }
  // the option (direction/variant) means something else for another effect:
  // it follows the effect it was chosen with
  if (next.mode !== base.mode) merged.option = next.option
  else if (fresh.mode !== base.mode) merged.option = fresh.option
  return merged
}
