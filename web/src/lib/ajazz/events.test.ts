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

import { describe, expect, it } from "vitest"
import { decodeVendorEvent } from "./events"

const pad = (...b: number[]) => [...b, ...new Array(31 - b.length).fill(0)]

describe("decodeVendorEvent", () => {
  it("reads a travel report: u16 LE depth, then the key", () => {
    expect(decodeVendorEvent(pad(27, 0x4a, 0x01, 14))).toEqual({
      type: "travel",
      travel: 330,
      key: 14,
    })
  })

  it.each([
    [pad(1, 2, 0), "profile"],
    [pad(4, 1, 0), "lighting"],
    [pad(7, 0, 0), "lighting"],
    [pad(29, 3, 0), "preset"],
    [pad(3, 2, 0), "options"],
    [pad(3, 0, 2), "options"],
    [pad(3, 0x10, 8), "options"],
    [pad(3, 1, 9), "options"],
    [pad(19, 0, 0), "sleep"],
    [pad(13, 0, 0), "reset"],
  ])("maps %j to %s", (bytes, type) => {
    expect(decodeVendorEvent(bytes)?.type).toBe(type)
  })

  it("ignores everything else", () => {
    for (const b of [
      pad(),
      pad(15, 1, 0),
      pad(15, 0, 0),
      pad(8, 1, 0),
      pad(13, 1, 0),
      pad(3, 0, 5),
      pad(128, 0, 1),
      [27, 1],
      [],
    ])
      expect(decodeVendorEvent(b)).toBeNull()
  })
})
