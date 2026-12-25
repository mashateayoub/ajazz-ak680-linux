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
import { globalStateContext } from "../context.svelte"
import { AdvancedQuery, advancedQueryContext } from "./advanced-query.svelte"
import { KeymapQuery, keymapQueryContext } from "./keymap-query.svelte"
import {
  LiveTravelQuery,
  liveTravelQueryContext,
} from "./live-travel-query.svelte"
import { MacroQuery, macroQueryContext } from "./macro-query.svelte"
import { PictureQuery, pictureQueryContext } from "./picture-query.svelte"
import { ProfileQuery, profileQueryContext } from "./profile-query.svelte"
import { SettingsQuery, settingsQueryContext } from "./settings-query.svelte"
import { PendingChanges, pendingChangesContext } from "./staged.svelte"
import { TravelQuery, travelQueryContext } from "./travel-query.svelte"

export function setConfiguratorQueryContext() {
  // queries register their staged edits here, in the order they are written
  const keyboard = keyboardContext.get()
  const globalState = globalStateContext.get()
  pendingChangesContext.set(
    new PendingChanges({
      app: () => globalState.profile,
      keyboard: () => keyboard.getProfile(),
    }),
  )
  // before the keymap: a key is only bound once its macro is there
  macroQueryContext.set(new MacroQuery())
  keymapQueryContext.set(new KeymapQuery())
  travelQueryContext.set(new TravelQuery())
  // after the keymap and the travel settings, which it changes parts of
  advancedQueryContext.set(new AdvancedQuery())
  liveTravelQueryContext.set(new LiveTravelQuery())
  // before the lighting that may show them
  pictureQueryContext.set(new PictureQuery())
  settingsQueryContext.set(new SettingsQuery())
  // Profile query depends on all other queries.
  profileQueryContext.set(new ProfileQuery())
}
