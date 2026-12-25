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
/** Back up the whole keyboard to one file, and put such a file back. */

import { usesSubLayers } from "$lib/ajazz/advanced"
import type { KeyTravel } from "$lib/ajazz/device"
import {
  MACRO_MAX_BYTES,
  MACRO_SLOTS,
  macroSize,
  UnknownMacroError,
} from "$lib/ajazz/macros"
import {
  normalizeLighting,
  NUM_PICTURES,
  NUM_PROFILES,
  RAPID_TRIGGER,
  type FnOs,
  type Keycode,
} from "$lib/ajazz/protocol"
import type { Keyboard } from "$lib/keyboard"
import { sameValue as same } from "$lib/same-value"
import { backupSchema, invalidTravel, type Backup } from "./schema"

export { backupSchema, invalidTravel, type Backup } from "./schema"

type ProfileData = Backup["profiles"][number]
type FnLayers = Backup["fnLayers"]
/** The AK680 MAX has one Fn layer for each of these. */
const FN_LAYERS = ["win", "mac"] as const satisfies FnOs[]
const FN_NAMES = { win: "Windows", mac: "macOS" }

/** What is being done, and how far it is (0..1). */
export type Progress = (step: string, done: number) => void

/** Counts steps; `scale` maps them to a part of a longer job. */
const counter = (total: number, report?: Progress, from = 0, to = 1) => {
  let n = 0
  return (step: string) =>
    report?.(step, from + ((to - from) * Math.min(n++, total)) / total)
}

const range = (n: number) => [...Array(n).keys()]
const keysOf = (keyboard: Keyboard) =>
  keyboard.metadata.layout.keymap.flat().map(({ key }) => key)

/** Travel, advanced keys and lighting are always those of the active profile. */
async function onProfile<T>(
  keyboard: Keyboard,
  profile: number,
  fn: () => Promise<T>,
): Promise<T> {
  const ensure = async () => {
    if ((await keyboard.getProfile()) !== profile)
      throw new Error("the keyboard switched profile")
  }
  if ((await keyboard.getProfile()) !== profile) {
    await keyboard.setProfile(profile)
    await ensure()
  }
  const result = await fn()
  await ensure()
  return result
}

const BACKUP_STEPS = 3 * NUM_PROFILES + FN_LAYERS.length + 3

async function readAll(
  keyboard: Keyboard,
  step: (name: string) => void,
): Promise<Backup> {
  const activeProfile = await keyboard.getProfile()
  const profiles: ProfileData[] = []
  try {
    for (const p of range(NUM_PROFILES)) {
      const name = `profile ${p + 1}`
      step(`${name}: keys`)
      const keymap = await keyboard.getBaseLayer(p)
      profiles.push(
        await onProfile(keyboard, p, async () => {
          step(`${name}: key travel`)
          const { preset } = await keyboard.getMagnetismMode()
          const travel = await keyboard.getTravel()
          step(`${name}: advanced keys`)
          const advanced = await keyboard.getAdvancedKeys(p)
          const lighting = await keyboard.getLighting()
          return { keymap, travel, advanced, preset, lighting }
        }),
      )
    }
  } finally {
    if ((await keyboard.getProfile()) !== activeProfile)
      await keyboard.setProfile(activeProfile)
  }
  const fnLayers = {} as FnLayers
  for (const os of FN_LAYERS) {
    step(`Fn layer for ${FN_NAMES[os]}`)
    fnLayers[os] = await keyboard.getFnLayer({ os, fnIndex: 0 })
  }
  step("macros")
  const macros: Backup["macros"] = []
  for (const slot of range(MACRO_SLOTS)) {
    try {
      macros.push(await keyboard.getMacro(slot))
    } catch (err) {
      if (!(err instanceof UnknownMacroError)) throw err
      macros.push("unknown")
    }
  }
  step("pictures")
  const pictures: Backup["pictures"] = []
  for (const i of range(NUM_PICTURES))
    pictures.push(await keyboard.getPicture(i))
  step("power and input settings")
  return {
    format: "ajazz-config-backup",
    version: 1,
    createdAt: new Date().toISOString(),
    keyboard: {
      name: keyboard.metadata.name,
      id: keyboard.id,
      firmware: keyboard.firmwareVersion,
    },
    activeProfile,
    profiles,
    fnLayers,
    macros,
    pictures,
    sleep: await keyboard.getSleepTimes(),
    options: await keyboard.getKeyboardOptions(),
  }
}

/** Read everything. The active profile is switched meanwhile, and put back. */
export const createBackup = (keyboard: Keyboard, report?: Progress) =>
  readAll(keyboard, counter(BACKUP_STEPS, report))

/** Things a backup had to leave out. */
export const backupGaps = (backup: Backup) => [
  ...backup.macros.flatMap((m, i) =>
    m === "unknown" ? [`Macro ${i + 1}`] : [],
  ),
  ...backup.profiles.flatMap((p, i) =>
    p.advanced.flatMap((a, k) =>
      a?.type === "other" ? [`Profile ${i + 1}: the mode of key ${k}`] : [],
    ),
  ),
]

/**
 * Parse a backup file and check that it can be written to this keyboard.
 * Throws an Error that says what is wrong.
 */
export function parseBackup(text: string, keyboard: Keyboard): Backup {
  let data
  try {
    data = backupSchema.safeParse(JSON.parse(text))
  } catch {
    // not JSON at all
  }
  if (!data?.success)
    throw new Error("This file is not a keyboard backup made by this app.")
  const backup = data.data
  if (backup.keyboard.id !== keyboard.id)
    throw new Error(
      `This backup is from another keyboard (${backup.keyboard.name}, ${backup.keyboard.id}).`,
    )
  for (const [i, { travel, advanced }] of backup.profiles.entries()) {
    const bad = invalidTravel(keyboard.metadata, travel)
    if (bad) throw new Error(`Profile ${i + 1}: ${bad}.`)
    for (const a of advanced)
      if (a?.type === "modTap" && (a.time < 10 || a.time > 1000))
        throw new Error(`Profile ${i + 1}: a hold time is out of range.`)
  }
  for (const [i, m] of backup.macros.entries())
    if (m !== null && m !== "unknown" && macroSize(m) > MACRO_MAX_BYTES)
      throw new Error(`Macro ${i + 1} is too long.`)
  return backup
}

/** What differs between two backups, one line per setting. */
export function compareBackups(
  a: Backup,
  b: Backup,
  metadata: Keyboard["metadata"],
): string[] {
  const out: string[] = []
  const keys = metadata.layout.keymap.flat().map(({ key }) => key)
  const perKey = (what: string, x: unknown[], y: unknown[]) => {
    const names = keys
      .filter((k) => !same(x[k], y[k]))
      .map((k) => metadata.keyNames[String(k)] ?? `key ${k}`)
    if (names.length === 0) return
    const shown = names.slice(0, 8).join(", ")
    const more = names.length > 8 ? ` and ${names.length - 8} more` : ""
    out.push(`${what}: ${shown}${more}`)
  }
  const whole = (what: string, x: unknown, y: unknown) => {
    if (!same(x, y)) out.push(what)
  }
  for (const [i, p] of a.profiles.entries()) {
    const q = b.profiles[i]
    const name = `Profile ${i + 1}`
    perKey(`${name}, keymap`, p.keymap, q.keymap)
    const fields = (t: KeyTravel) => [
      t.actuation,
      t.release,
      t.rtPress,
      t.rtRelease,
      t.deadZone,
      t.mode & RAPID_TRIGGER,
    ]
    perKey(`${name}, key travel`, p.travel.map(fields), q.travel.map(fields))
    perKey(`${name}, advanced keys`, p.advanced, q.advanced)
    whole(`${name}, preset`, p.preset, q.preset)
    whole(`${name}, lighting`, stored(p), stored(q))
  }
  for (const os of FN_LAYERS)
    perKey(`Fn layer for ${FN_NAMES[os]}`, a.fnLayers[os], b.fnLayers[os])
  for (const i of range(MACRO_SLOTS))
    whole(`Macro ${i + 1}`, a.macros[i], b.macros[i])
  for (const i of range(NUM_PICTURES))
    whole(`Picture ${i + 1}`, a.pictures[i], b.pictures[i])
  whole("Sleep times", a.sleep, b.sleep)
  whole("Input settings", a.options, b.options)
  whole("Active profile", a.activeProfile, b.activeProfile)
  return out
}

/** Without what the effect doesn't use. */
const stored = ({ lighting }: ProfileData) => normalizeLighting(lighting)

export type RestoreResult = {
  /** what was on the keyboard before */
  before: Backup
  /** settings that read back different from the file */
  differences: string[]
}

/**
 * Make the keyboard hold what `backup` says, writing only what differs, then
 * read everything back and compare.
 */
export async function restoreBackup(
  keyboard: Keyboard,
  backup: Backup,
  report?: Progress,
  /** called with the settings found, before anything is written */
  onBefore?: (before: Backup) => void,
): Promise<RestoreResult> {
  const before = await readAll(
    keyboard,
    counter(BACKUP_STEPS, (s, d) => report?.(`Reading ${s}`, d), 0, 0.4),
  )
  onBefore?.(before)
  await writeAll(
    keyboard,
    before,
    backup,
    counter(NUM_PROFILES + 4, (s, d) => report?.(`Writing ${s}`, d), 0.4, 0.6),
  )
  const after = await readAll(
    keyboard,
    counter(BACKUP_STEPS, (s, d) => report?.(`Checking ${s}`, d), 0.6, 1),
  )
  return {
    before,
    differences: compareBackups(backup, after, keyboard.metadata),
  }
}

async function writeAll(
  keyboard: Keyboard,
  now: Backup,
  next: Backup,
  step: (name: string) => void,
) {
  // macros first: keys must never play one that isn't there yet
  step("macros")
  for (const [i, m] of next.macros.entries())
    if (m !== "unknown" && !same(m, now.macros[i]))
      await keyboard.setMacro(i, m)
  step("pictures")
  for (const [i, p] of next.pictures.entries())
    if (!same(p, now.pictures[i])) await keyboard.setPicture(i, p)
  step("Fn layers")
  for (const os of FN_LAYERS)
    for (const key of keysOf(keyboard)) {
      const keycode = next.fnLayers[os][key]
      if (keycode !== now.fnLayers[os][key])
        await keyboard.setFnKey({ os, fnIndex: 0 }, key, keycode)
    }
  for (const p of range(NUM_PROFILES)) {
    step(`profile ${p + 1}`)
    await onProfile(keyboard, p, () =>
      writeProfile(keyboard, p, now.profiles[p], next.profiles[p]),
    )
  }
  step("power and input settings")
  await keyboard.setSleepTimes(next.sleep)
  await keyboard.setKeyboardOptions(next.options)
  if ((await keyboard.getProfile()) !== next.activeProfile)
    await keyboard.setProfile(next.activeProfile)
}

/** `p` is the active profile. */
async function writeProfile(
  keyboard: Keyboard,
  p: number,
  now: ProfileData,
  next: ProfileData,
) {
  let { advanced } = now
  // a preset replaces the travel values of every key
  if (next.preset !== now.preset) {
    await keyboard.setMagnetismMode(
      { ...(await keyboard.getMagnetismMode()), preset: next.preset },
      p,
    )
    advanced = await keyboard.getAdvancedKeys(p)
  }
  const keys = keysOf(keyboard)
  // "other" modes can't be made by this app: such keys stay as they are and
  // show up in the comparison
  const changes = keys.flatMap((key) => {
    const a = next.advanced[key]
    return a?.type === "other" || same(a, advanced[key])
      ? []
      : [{ key, next: a }]
  })
  if (changes.length > 0) await keyboard.setAdvancedKeys(p, changes)
  const travel = await keyboard.getTravel()
  // keys with a mode of their own got their keycodes with it
  const keymap: Keycode[] = await keyboard.getBaseLayer(p)
  for (const key of keys)
    if (
      !usesSubLayers(travel[key].mode) &&
      keymap[key] !== next.keymap[key] &&
      !usesSubLayers(next.travel[key].mode)
    )
      await keyboard.setKey({
        profile: p,
        layer: 0,
        key,
        keycode: next.keymap[key],
      })
  await keyboard.restoreTravel(
    next.travel.map((t, i) => ({
      ...t,
      mode: (travel[i].mode & ~RAPID_TRIGGER) | (t.mode & RAPID_TRIGGER),
    })),
    p,
  )
  await keyboard.setLighting(next.lighting, p)
}
