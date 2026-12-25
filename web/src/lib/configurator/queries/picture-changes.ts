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
/** Pure helpers for staged edits to the custom pictures. */

import type { Picture, Rgb } from "$lib/ajazz/protocol"
import { sameValue } from "./staged.svelte"

const recoloured = (base: Picture, next: Picture) =>
  next.filter((c, i) => !sameValue(c, base[i])).length

export const pictureWrites = (base: Picture[], next: Picture[]) =>
  next.flatMap((picture, index) =>
    sameValue(picture, base[index]) ? [] : [{ index, picture }],
  )

export const describePictures = (base: Picture[], next: Picture[]) =>
  pictureWrites(base, next).map(({ index, picture }) => {
    const n = recoloured(base[index], picture)
    return `Picture ${index + 1}: ${n} key${n === 1 ? "" : "s"} recoloured`
  })

/** The keys edited since `base`, on top of what the keyboard has now. */
export const mergePictures = (
  base: Picture[],
  fresh: Picture[],
  next: Picture[],
) =>
  fresh.map((picture, p) =>
    picture.map((c, i) => (sameValue(next[p][i], base[p][i]) ? c : next[p][i])),
  )

/** `picture` with the given keys in one colour. */
export const painted = (picture: Picture, keys: number[], color: Rgb) =>
  picture.map((c, i) => (keys.includes(i) ? color : c))
