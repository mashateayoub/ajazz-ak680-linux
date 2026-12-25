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
import { AjazzDevice } from "./device"
import { SerialLink, type Link } from "./link"
import {
  PICTURE_KEYS,
  setPicturePages,
  type Picture,
  type Rgb,
} from "./protocol"

/** Another colour for every key. */
const picture: Picture = Array.from({ length: PICTURE_KEYS }, (_, i): Rgb => [
  i,
  255 - i,
  i % 7,
])

describe("custom pictures", () => {
  it("are sent as seven pages, the last one shorter", () => {
    const pages = setPicturePages(2, picture).map((p) => p.msg)
    expect(pages.map((m) => m.slice(0, 8))).toEqual([
      [12, 2, 255, 0, 56, 0, 0, 0],
      [12, 2, 255, 1, 56, 0, 0, 0],
      [12, 2, 255, 2, 56, 0, 0, 0],
      [12, 2, 255, 3, 56, 0, 0, 0],
      [12, 2, 255, 4, 56, 0, 0, 0],
      [12, 2, 255, 5, 56, 0, 0, 0],
      [12, 2, 255, 6, 42, 1, 0, 0],
    ])
    expect(pages.every((m) => m.length === 64)).toBe(true)
  })

  it("come back with every key in its colour", async () => {
    const memory = new Uint8Array(6 * 64)
    const link: Link = {
      wireless: false,
      control: async () => {},
      write: async (msg) => {
        const m = Array.from(msg)
        memory.set(m.slice(8, 8 + m[4]), m[3] * 56)
      },
      query: async (msg) =>
        msg[0] === 140
          ? memory.slice(msg[3] * 64, msg[3] * 64 + 64)
          : Uint8Array.from([msg[0], ...new Array<number>(63).fill(0)]),
    }
    const device = new AjazzDevice(new SerialLink(link))
    await device.setPicture(0, picture)
    expect(await device.picture(0)).toEqual(picture)
  })

  it("aren't sent if the keyboard can't hold them", () => {
    expect(() => setPicturePages(0, picture.slice(1))).toThrow(RangeError)
    expect(() =>
      setPicturePages(0, [[256, 0, 0], ...picture.slice(1)]),
    ).toThrow(RangeError)
  })
})
