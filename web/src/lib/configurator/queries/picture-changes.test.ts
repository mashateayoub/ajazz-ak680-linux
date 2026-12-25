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
import type { Picture, Rgb } from "$lib/ajazz/protocol"
import { describe, expect, it } from "vitest"
import {
  describePictures,
  mergePictures,
  painted,
  pictureWrites,
} from "./picture-changes"

const RED: Rgb = [255, 0, 0]
const BLUE: Rgb = [0, 0, 255]
const OFF: Rgb = [0, 0, 0]
const dark: Picture = [OFF, OFF, OFF]

describe("staged pictures", () => {
  it("write only the pictures that changed", () => {
    const next = painted(dark, [0, 2], RED)
    expect(next).toEqual([RED, OFF, RED])
    expect(pictureWrites([dark, dark], [dark, next])).toEqual([
      { index: 1, picture: next },
    ])
    expect(describePictures([dark, dark], [dark, next])).toEqual([
      "Picture 2: 2 keys recoloured",
    ])
  })

  it("keep what was changed on the keyboard meanwhile", () => {
    const fresh = painted(dark, [1, 2], BLUE)
    const next = painted(dark, [0, 1], RED)
    expect(mergePictures([dark], [fresh], [next])).toEqual([[RED, RED, BLUE]])
  })
})
