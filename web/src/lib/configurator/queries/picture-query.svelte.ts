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
import { NUM_PICTURES, type Picture, type Rgb } from "$lib/ajazz/protocol"
import { keyboardContext } from "$lib/keyboard"
import { Context, resource, type ResourceReturn } from "runed"
import {
  describePictures,
  mergePictures,
  painted,
  pictureWrites,
} from "./picture-changes"
import { pendingChangesContext, Staged } from "./staged.svelte"

/** The five custom pictures: one colour per key, shared by all profiles. */
export class PictureQuery {
  pictures: ResourceReturn<Picture[]>
  staged: Staged<Picture[]>
  /** Set when a picture is first shown. */
  wanted = $state(false)

  #keyboard = keyboardContext.get()

  constructor() {
    this.pictures = resource(
      () => this.wanted,
      async () => {
        const pictures: Picture[] = []
        for (let i = 0; i < NUM_PICTURES; i++)
          pictures.push(await this.#keyboard.getPicture(i))
        return pictures
      },
      { lazy: true },
    )
    this.staged = pendingChangesContext.get().register(
      new Staged(this.pictures, {
        label: "Pictures",
        perProfile: false,
        describe: describePictures,
        merge: mergePictures,
        write: async (base, next) => {
          for (const { index } of pictureWrites(base, next)) {
            // keys that weren't edited keep what the keyboard has by now
            const fresh = await this.#keyboard.getPicture(index)
            const [picture] = mergePictures(
              [base[index]],
              [fresh],
              [next[index]],
            )
            await this.#keyboard.setPicture(index, picture)
          }
        },
      }),
    )
  }

  /** Returns true if the change was staged. */
  paint(index: number, keys: number[], color: Rgb): boolean {
    if (this.pictures.current === undefined || this.pictures.loading)
      return false
    return this.staged.stage((current) =>
      current.map((p, i) => (i === index ? painted(p, keys, color) : p)),
    )
  }
}

export const pictureQueryContext = new Context<PictureQuery>(
  "ajazz-picture-query",
)
