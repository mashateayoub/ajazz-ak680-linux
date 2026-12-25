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

import { keyboardContext } from "$lib/keyboard"
import type { KeyboardLayout } from "$lib/keyboard/metadata"
import { Context, PersistedState } from "runed"
import { SvelteSet } from "svelte/reactivity"
import z from "zod"

export class ConfiguratorRemapState {
  layer = $state(0)
  key: number | null = $state(null)

  reset() {
    this.layer = 0
    this.key = null
  }
  setLayer(layer: number) {
    this.layer = layer
    this.key = null
  }
}

export const remapStateContext = new Context<ConfiguratorRemapState>(
  "ajazz-remap-state",
)

export class ConfiguratorPerformanceState {
  keys = new SvelteSet<number>()
  showKeymap = $state(false)
  /** poll live key travel for the caps and the travel scope */
  live = $state(true)
  /** key shown in the travel scope; null = the first selected key */
  focus: number | null = $state(null)
  /** slider positions while dragging, so the scope previews them */
  draft: Partial<
    Record<
      "actuation" | "release" | "rtPress" | "rtRelease" | "deadZone",
      number
    >
  > = $state({})

  /** the key the scope follows */
  get scopeKey(): number | null {
    if (this.focus !== null) return this.focus
    for (const k of this.keys) return k
    return null
  }

  reset() {
    this.keys.clear()
    this.showKeymap = false
    this.focus = null
    this.draft = {}
  }
}

export const performanceStateContext =
  new Context<ConfiguratorPerformanceState>("ajazz-performance-state")

/** What the next click on the board or on a keycode is for. */
export type AdvancedSlot =
  | "partner"
  | "tap"
  | "hold"
  | "keycode"
  /** a DKS binding, 0..3 */
  | number

export class ConfiguratorAdvancedState {
  key: number | null = $state(null)
  slot: AdvancedSlot | null = $state(null)

  select(key: number | null) {
    this.key = key
    this.slot = null
  }
}

export const advancedStateContext = new Context<ConfiguratorAdvancedState>(
  "ajazz-advanced-state",
)

export class ConfiguratorMacroState {
  /** slot being edited */
  slot: number | null = $state(null)
}

export const macroStateContext = new Context<ConfiguratorMacroState>(
  "ajazz-macro-state",
)

export type ConfiguratorTabs =
  | "profiles"
  | "remap"
  | "performance"
  | "advanced"
  | "macros"
  | "calibration"
  | "tester"
  | "lighting"
  | "settings"

export class ConfiguratorGlobalState {
  tab: ConfiguratorTabs = $state("remap")
  profile = $state(0)

  #remapState: ConfiguratorRemapState
  #performanceState: ConfiguratorPerformanceState
  #advancedState: ConfiguratorAdvancedState

  constructor() {
    this.#remapState = remapStateContext.get()
    this.#performanceState = performanceStateContext.get()
    this.#advancedState = advancedStateContext.get()
  }

  setProfile(profile: number) {
    this.profile = profile
    this.#remapState.reset()
    this.#performanceState.reset()
    this.#advancedState.select(null)
  }
}

export const globalStateContext = new Context<ConfiguratorGlobalState>(
  "ajazz-configurator-state",
)

export const persistedStateSchema = z.object({
  layoutOptions: z.array(z.int().min(0)),
})

export type ConfiguratorPersistedState = z.infer<typeof persistedStateSchema>

export const persistedStateContext = new Context<
  PersistedState<ConfiguratorPersistedState>
>("ajazz-persisted-state")

function setConfiguratorPersistedState() {
  const { id, metadata } = keyboardContext.get()
  const defaultPersistedState: ConfiguratorPersistedState = {
    layoutOptions: Array(metadata.layout.labels.length).fill(0),
  }
  persistedStateContext.set(
    new PersistedState(id, defaultPersistedState, {
      serializer: {
        serialize: JSON.stringify,
        deserialize: (val) => {
          try {
            return persistedStateSchema
              .refine(({ layoutOptions }) => {
                const { layout } = metadata
                const optionMaxValues = layout.labels.map((l) =>
                  typeof l === "string" ? 2 : l.length - 1,
                )
                return (
                  layoutOptions.length === layout.labels.length &&
                  layoutOptions.every((o, i) => o < optionMaxValues[i])
                )
              })
              .parse(JSON.parse(val))
          } catch (err) {
            console.error(err)
            return defaultPersistedState
          }
        },
      },
    }),
  )
}

export type DisplayLayoutKey = {
  key: number
  w: number
  h: number
  x: number
  y: number
}

function getKeyCoordinates({ keymap }: KeyboardLayout) {
  const coordinates: [number, number][] = []
  const position = [0, 0]

  for (const row of keymap) {
    for (const { w, x, y } of row) {
      position[0] += x
      position[1] += y
      coordinates.push([position[0], position[1]])
      position[0] += w
    }
    position[0] = 0
    position[1]++
  }

  return coordinates
}

export class DisplayLayout {
  width: number
  height: number
  displayKeys: DisplayLayoutKey[]

  #layout = keyboardContext.get().metadata.layout
  #layoutOptions = $derived(persistedStateContext.get().current.layoutOptions)

  constructor() {
    const keys = this.#layout.keymap.flat()
    const coordinates = getKeyCoordinates(this.#layout)
    const [width, height] = keys.reduce(
      (acc, { w, h, option }, i) => {
        if (option !== undefined && option[1] !== 0) return acc
        acc[0] = Math.max(acc[0], coordinates[i][0] + w)
        acc[1] = Math.max(acc[1], coordinates[i][1] + h)
        return acc
      },
      [0, 0],
    )
    const optionAnchors = keys.reduce(
      (acc, { option }, i) => {
        if (option === undefined) return acc
        const [k, v] = option
        acc[k][v][0] = Math.min(acc[k][v][0], coordinates[i][0])
        acc[k][v][1] = Math.min(acc[k][v][1], coordinates[i][1])
        return acc
      },
      this.#layout.labels.map((l) =>
        [...Array(typeof l === "string" ? 2 : l.length - 1)].map(() => [
          Number.MAX_SAFE_INTEGER,
          Number.MAX_SAFE_INTEGER,
        ]),
      ),
    )

    this.width = width
    this.height = height
    this.displayKeys = $derived.by(() =>
      keys.reduce((acc, { key, w, h, option }, i) => {
        let [x, y] = coordinates[i]
        if (option !== undefined) {
          const [k, v] = option
          if (v !== this.#layoutOptions[k]) {
            return acc
          } else {
            x += optionAnchors[k][0][0] - optionAnchors[k][v][0]
            y += optionAnchors[k][0][1] - optionAnchors[k][v][1]
          }
        }
        acc.push({ key, w, h, x, y })
        return acc
      }, [] as DisplayLayoutKey[]),
    )
  }
}

export const displayLayoutContext = new Context<DisplayLayout>(
  "ajazz-display-layout",
)

export function setConfiguratorStateContext() {
  remapStateContext.set(new ConfiguratorRemapState())
  performanceStateContext.set(new ConfiguratorPerformanceState())
  advancedStateContext.set(new ConfiguratorAdvancedState())
  macroStateContext.set(new ConfiguratorMacroState())
  // Global state depends on all other states.
  globalStateContext.set(new ConfiguratorGlobalState())
  setConfiguratorPersistedState()
  displayLayoutContext.set(new DisplayLayout())
}
