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

/**
 * What the keyboard reports by itself: input report 5 of the vendor collection
 * 0xFFFF/0x01 (decoder `watchVender` in the official UI; see
 * docs/PROTOCOL.md "Vendor events"). Bytes are those after the report ID.
 */
export type VendorEvent =
  /** live depth of one key, 0.01 mm (only after `travelReports(true)`) */
  | { type: "travel"; key: number; travel: number }
  /** the active profile was switched */
  | { type: "profile" }
  /** effect, brightness, speed or colour */
  | { type: "lighting" }
  /** comfort / sensitive / gaming / custom, or gamepad mode */
  /** travel values changed (other keyboards: another travel preset) */
  | { type: "preset" }
  /** Win/Mac mode, Fn layer or another keyboard option */
  | { type: "options" }
  | { type: "sleep" }
  /** factory reset with the keyboard's own shortcut */
  | { type: "reset" }

export const VENDOR_REPORT_ID = 5

export function decodeVendorEvent(b: ArrayLike<number>): VendorEvent | null {
  if (b.length < 3) return null
  const [b0, b1, b2] = [b[0], b[1], b[2]]
  if (b0 === 27)
    return b.length < 4
      ? null
      : { type: "travel", travel: b1 | (b2 << 8), key: b[3] }
  if (b0 === 1) return { type: "profile" }
  // OS mode (b2 0 or 2), power saving (4, 9), Fn layer (8)
  if (b0 === 3) return [0, 2, 4, 8, 9].includes(b2) ? { type: "options" } : null
  if (b0 >= 4 && b0 <= 7) return { type: "lighting" }
  if (b0 === 29) return { type: "preset" }
  if (b1 === 0 && b2 === 0) {
    if (b0 === 13) return { type: "reset" }
    if (b0 === 19) return { type: "sleep" }
  }
  // side lights, microphone, screen, "start"/"stop" of a long operation, ...
  return null
}
