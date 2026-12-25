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

import { isSupportedKeycode, Keycode } from "$lib/ajazz/keycodes"
import { decodeMacroKeycode, MacroPlay } from "$lib/ajazz/macros"
import { unpackKeycode } from "$lib/ajazz/protocol"
import type { Component } from "svelte"
import { basicKeycodeMetadata, basicKeycodes } from "./basic"
import { extendedKeycodeMetadata, extendedKeycodes } from "./extended"
import { mediaKeycodeMetadata, mediaKeycodes } from "./media"
import { mouseKeycodeMetadata, mouseKeycodes } from "./mouse"
import { getSpecialKeycodes, specialKeycodeMetadata } from "./special"

export const keycodeCategories = {
  BASIC: "Basic",
  EXTENDED: "Extended",
  SPECIAL: "Special",
  MEDIA: "Media",
  MOUSE: "Mouse",
  KEYBOARD: "Keyboard",
  UNKNOWN: "Unknown",
} as const

export type KeycodeCategory =
  (typeof keycodeCategories)[keyof typeof keycodeCategories]

export type KeycodeMetadata = {
  name: string
  tooltip?: string
  display?: (string | Component)[]
  keycode: Keycode
  webCodes: string[]
  category: KeycodeCategory
}

export const keycodeMetadata: KeycodeMetadata[] = [
  ...basicKeycodeMetadata,
  ...extendedKeycodeMetadata,
  ...specialKeycodeMetadata,
  ...mediaKeycodeMetadata,
  ...mouseKeycodeMetadata,
].filter(({ keycode }) => isSupportedKeycode(keycode))

const keycodeMetadataMap = new Map(
  keycodeMetadata.map((metadata) => [metadata.keycode as number, metadata]),
)

const hex = (k: number) => `0x${(k >>> 0).toString(16).padStart(8, "0")}`

export const MACRO_PLAY_NAMES: Record<MacroPlay, string> = {
  [MacroPlay.TIMES]: "played a set number of times",
  [MacroPlay.TOGGLE]: "on until pressed again",
  [MacroPlay.HELD]: "while the key is held",
}

/**
 * Keycodes the vendor firmware/driver uses that this app doesn't edit yet;
 * shown with a readable name so existing bindings are recognisable.
 */
function describeVendorKeycode(keycode: number): KeycodeMetadata | null {
  const [type, b1, b2] = unpackKeycode(keycode)
  const make = (name: string, tooltip: string): KeycodeMetadata => ({
    name,
    tooltip,
    keycode,
    webCodes: [],
    category: "Keyboard",
  })
  switch (type) {
    case 0:
      if (b1 !== 0 && b2 !== 0) {
        const mod = keycodeMetadataMap.get(b1 << 8)?.name ?? hex(b1)
        const key = keycodeMetadataMap.get(b2 << 8)?.name ?? hex(b2)
        return make(`${mod}+${key}`, `Combination ${mod} + ${key}`)
      }
      return null
    case 8:
      return make(`Profile\n${b2 + 1}`, "Switch profile (vendor keycode)")
    case 9: {
      const macro = decodeMacroKeycode(keycode)
      if (!macro)
        return make(`Macro\n${b2 + 1}`, `Unknown macro key ${hex(keycode)}`)
      return make(
        `Macro\n${macro.index + 1}`,
        `Macro ${macro.index + 1}, ${MACRO_PLAY_NAMES[macro.play]}`,
      )
    }
    case 10:
      return make(`Special\n${b1}`, `Vendor function ${hex(keycode)}`)
    case 13:
      return make("Light", `Lighting control ${hex(keycode)}`)
    case 14:
      return make("Conn", `Connection switch ${hex(keycode)}`)
    case 22:
      return make("Snap", `Snap/SOCD key ${hex(keycode)}`)
    default:
      return null
  }
}

export function getKeycodeMetadata(keycode: Keycode | number): KeycodeMetadata {
  return (
    keycodeMetadataMap.get(keycode) ??
    describeVendorKeycode(keycode) ?? {
      name: hex(keycode),
      tooltip: `Unknown Keycode: ${hex(keycode)}`,
      keycode,
      webCodes: [],
      category: "Unknown",
    }
  )
}

export function getCategorizedKeycodes(): [KeycodeCategory, number[]][] {
  const supported = (list: number[]) => list.filter(isSupportedKeycode)
  return [
    ["Basic", supported(basicKeycodes)],
    ["Extended", supported(extendedKeycodes)],
    ["Special", supported(getSpecialKeycodes())],
    ["Media", supported(mediaKeycodes)],
    ["Mouse", supported(mouseKeycodes)],
  ]
}

/**
 * Bindings this app can show but not edit (lighting/connection keys, modifier combos made in the official app, unknown codes). Writes must not
 * replace them: change them with the official app.
 */
export function isProtectedKeycode(keycode: number) {
  if (keycode === Keycode.KC_NO || decodeMacroKeycode(keycode)) return false
  const { category } = getKeycodeMetadata(keycode)
  return category === "Keyboard" || category === "Unknown"
}
