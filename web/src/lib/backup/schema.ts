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
/** File formats: one profile (Profiles tab) and a backup of the whole keyboard. */

import { DKS_BINDINGS } from "$lib/ajazz/advanced"
import type { KeyTravel } from "$lib/ajazz/device"
import { MACRO_SLOTS } from "$lib/ajazz/macros"
import {
  MATRIX_SIZE,
  NUM_PICTURES,
  NUM_PROFILES,
  PICTURE_KEYS,
} from "$lib/ajazz/protocol"
import type { KeyboardMetadata } from "$lib/keyboard/metadata"
import z from "zod"

const u8 = z.int().min(0).max(255)
const u16 = z.int().min(0).max(0xffff)
const s8 = z.int().min(-127).max(127)
const keycode = z.int().min(0).max(0xffffffff)
const layer = z.array(keycode).length(MATRIX_SIZE)
const rgb = z.tuple([u8, u8, u8])

const travel = z
  .array(
    z.object({
      actuation: u16,
      release: u16,
      rtPress: u16,
      rtRelease: u16,
      deadZone: u16,
      mode: u8,
    }),
  )
  .length(MATRIX_SIZE)

const lighting = z.object({
  mode: u8,
  brightness: u8,
  speed: u8,
  option: u8,
  rainbow: z.boolean(),
  rgb,
})

export const profileFileSchema = z.object({
  format: z.literal("ajazz-config-profile"),
  version: z.literal(1),
  keyboard: z.string(),
  keymap: layer,
  travel,
  lighting,
})
export type ProfileFile = z.infer<typeof profileFileSchema>

const stage = z.int().min(0).max(3)
const advancedKey = z.discriminatedUnion("type", [
  z.object({ type: z.literal("snap"), partner: u8 }),
  z.object({
    type: z.literal("modTap"),
    tap: keycode,
    hold: keycode,
    time: z.int().min(0).max(2550),
  }),
  z.object({ type: z.literal("toggle"), keycode, repeat: z.boolean() }),
  z.object({
    type: z.literal("dks"),
    start: u16,
    bindings: z
      .array(
        z.object({ keycode, stages: z.tuple([stage, stage, stage, stage]) }),
      )
      .max(DKS_BINDINGS),
  }),
  z.object({ type: z.literal("other"), mode: u8 }),
])

const macroEvent = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("key"),
    usage: z.int().min(4).max(239),
    down: z.boolean(),
    delay: u16,
  }),
  z.object({
    type: z.literal("button"),
    button: z.int().min(0).max(4),
    down: z.boolean(),
    delay: u16,
  }),
  z.object({ type: z.literal("move"), dx: s8, dy: s8, delay: u16 }),
  z.object({ type: z.literal("pause"), delay: u16 }),
])

const seconds = u16

export const backupSchema = z.object({
  format: z.literal("ajazz-config-backup"),
  version: z.literal(1),
  createdAt: z.iso.datetime(),
  keyboard: z.object({
    name: z.string(),
    /** e.g. "ajazz-2343": another model has another one */
    id: z.string(),
    firmware: z.int().min(0),
  }),
  activeProfile: z
    .int()
    .min(0)
    .max(NUM_PROFILES - 1),
  profiles: z
    .array(
      z.object({
        keymap: layer,
        travel,
        /** per matrix slot; null = a normal key */
        advanced: z.array(advancedKey.nullable()).length(MATRIX_SIZE),
        preset: z.enum(["comfort", "sensitive", "gaming", "custom"]),
        lighting,
      }),
    )
    .length(NUM_PROFILES),
  fnLayers: z.object({ win: layer, mac: layer }),
  /** per slot; null = empty, "unknown" = has steps this app can't read */
  macros: z
    .array(
      z
        .object({ repeat: u16, events: z.array(macroEvent) })
        .nullable()
        .or(z.literal("unknown")),
    )
    .length(MACRO_SLOTS),
  pictures: z.array(z.array(rgb).length(PICTURE_KEYS)).length(NUM_PICTURES),
  sleep: z.object({
    bluetooth: seconds,
    wireless: seconds,
    bluetoothDeep: seconds,
    wirelessDeep: seconds,
  }),
  options: z.object({
    os: z.enum(["win", "mac", "ios", "android"]),
    fnIndex: u8,
    antiTouch: z.boolean(),
    rtStability: z.int().min(0).max(4),
  }),
})
export type Backup = z.infer<typeof backupSchema>

/**
 * Values must fit the keyboard's real travel (0.01 mm units) on every
 * physical key; unused matrix slots keep whatever the file contains.
 * Returns what is wrong, or null.
 */
export function invalidTravel(
  metadata: KeyboardMetadata,
  travel: KeyTravel[],
): string | null {
  const lim = metadata.travel
  const mm = (v: number) => Math.round(v * 100)
  const ranges: [keyof KeyTravel, number, number][] = [
    ["actuation", 1, mm(lim.max)],
    ["release", 1, mm(lim.max)],
    ["rtPress", 1, mm(lim.rtMax)],
    ["rtRelease", 1, mm(lim.rtMax)],
    ["deadZone", 0, mm(lim.deadZoneMax)],
  ]
  for (const { key } of metadata.layout.keymap.flat()) {
    for (const [field, lo, hi] of ranges) {
      const v = travel[key][field]
      if (v < lo || v > hi) {
        const name = metadata.keyNames[String(key)] ?? `key ${key}`
        return `the file has ${field} = ${(v / 100).toFixed(2)} mm on ${name} (allowed ${(lo / 100).toFixed(2)}–${(hi / 100).toFixed(2)} mm)`
      }
    }
  }
  return null
}
