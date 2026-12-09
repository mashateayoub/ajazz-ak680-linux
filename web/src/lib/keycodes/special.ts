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
  ArrowBigLeftIcon,
  ArrowBigRightIcon,
  BookmarkIcon,
  CalculatorIcon,
  EarthIcon,
  FolderClosedIcon,
  Grid3x3Icon,
  LayoutDashboardIcon,
  MailIcon,
  RefreshCwIcon,
  SearchIcon,
  SunDimIcon,
  SunIcon,
} from "@lucide/svelte"
import { Keycode } from "$lib/ajazz/keycodes"
import type { KeycodeMetadata } from "."

export const specialKeycodeMetadata: KeycodeMetadata[] = [
  {
    name: "Mail",
    tooltip: "Open Mail",
    display: [MailIcon],
    keycode: Keycode.KC_MAIL,
    webCodes: ["LaunchMail"],
    category: "Special",
  },
  {
    name: "Calculator",
    tooltip: "Open Calculator",
    display: [CalculatorIcon],
    keycode: Keycode.KC_CALCULATOR,
    webCodes: [],
    category: "Special",
  },
  {
    name: "File Browser",
    tooltip: "Open File Browser",
    display: [FolderClosedIcon],
    keycode: Keycode.KC_MY_COMPUTER,
    webCodes: [],
    category: "Special",
  },
  {
    name: "Browser Search",
    tooltip: "Browser Search",
    display: [SearchIcon],
    keycode: Keycode.KC_WWW_SEARCH,
    webCodes: ["BrowserSearch"],
    category: "Special",
  },
  {
    name: "Browser Home",
    tooltip: "Open Browser",
    display: [EarthIcon],
    keycode: Keycode.KC_WWW_HOME,
    webCodes: ["BrowserHome"],
    category: "Special",
  },
  {
    name: "Browser Back",
    tooltip: "Browser Back",
    display: [ArrowBigLeftIcon],
    keycode: Keycode.KC_WWW_BACK,
    webCodes: ["BrowserBack"],
    category: "Special",
  },
  {
    name: "Browser Forward",
    tooltip: "Browser Forward",
    display: [ArrowBigRightIcon],
    keycode: Keycode.KC_WWW_FORWARD,
    webCodes: ["BrowserForward"],
    category: "Special",
  },
  {
    name: "Browser Refresh",
    tooltip: "Browser Refresh",
    display: [RefreshCwIcon],
    keycode: Keycode.KC_WWW_REFRESH,
    webCodes: ["BrowserRefresh"],
    category: "Special",
  },
  {
    name: "Browser Favorites",
    tooltip: "Browser Favorites",
    display: [BookmarkIcon],
    keycode: Keycode.KC_WWW_FAVORITES,
    webCodes: ["BrowserFavorites"],
    category: "Special",
  },
  {
    name: "Brightness Up",
    tooltip: "Increase Screen Brightness",
    display: [SunIcon],
    keycode: Keycode.KC_BRIGHTNESS_UP,
    webCodes: [],
    category: "Special",
  },
  {
    name: "Brightness Down",
    tooltip: "Decrease Screen Brightness",
    display: [SunDimIcon],
    keycode: Keycode.KC_BRIGHTNESS_DOWN,
    webCodes: [],
    category: "Special",
  },
  {
    name: "Mission Control",
    tooltip: "Open macOS Mission Control",
    display: [LayoutDashboardIcon],
    keycode: Keycode.KC_MISSION_CONTROL,
    webCodes: [],
    category: "Special",
  },
  {
    name: "Launchpad",
    tooltip: "Open macOS Launchpad",
    display: [Grid3x3Icon],
    keycode: Keycode.KC_LAUNCHPAD,
    webCodes: [],
    category: "Special",
  },
  {
    name: "Fn",
    tooltip: "Fn: hold for the Fn layer",
    keycode: Keycode.KC_FN,
    webCodes: [],
    category: "Special",
  },
]

export function getSpecialKeycodes() {
  return specialKeycodeMetadata.map(({ keycode }) => keycode)
}
