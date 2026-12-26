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

import {
  CrosshairIcon,
  GaugeIcon,
  Grid2x2Icon,
  KeyboardIcon,
  LayersIcon,
  LightbulbIcon,
  ListVideoIcon,
  PencilIcon,
  SettingsIcon,
} from "@lucide/svelte"
import type { Component } from "svelte"
import type { ConfiguratorTabs } from "../context.svelte"

// fits a 1366×768 laptop, and a 1080p screen at 150 % scaling
export const MIN_WINDOW_WIDTH = 1024
export const MIN_WINDOW_HEIGHT = 560

export type SidebarTabGroup = {
  group: string
  tabs: {
    label: string
    value: ConfiguratorTabs
    icon: Component
  }[]
}

export const sidebarTabGroups: SidebarTabGroup[] = [
  {
    group: "Configure",
    tabs: [
      { label: "Profiles", value: "profiles", icon: Grid2x2Icon },
      { label: "Remap", value: "remap", icon: PencilIcon },
      { label: "Performance", value: "performance", icon: GaugeIcon },
      { label: "Advanced Keys", value: "advanced", icon: LayersIcon },
      { label: "Macros", value: "macros", icon: ListVideoIcon },
      { label: "Lighting", value: "lighting", icon: LightbulbIcon },
    ],
  },
  {
    group: "Maintain",
    tabs: [
      { label: "Calibration", value: "calibration", icon: CrosshairIcon },
      { label: "Key Tester", value: "tester", icon: KeyboardIcon },
      { label: "Settings", value: "settings", icon: SettingsIcon },
    ],
  },
]

export const tabLabel = (value: ConfiguratorTabs) =>
  sidebarTabGroups.flatMap((g) => g.tabs).find((t) => t.value === value)
    ?.label ?? value
