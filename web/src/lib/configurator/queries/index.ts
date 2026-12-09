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

import type { ResourceReturn } from "runed"
import { toast } from "svelte-sonner"
import { KeymapQuery, keymapQueryContext } from "./keymap-query.svelte"
import {
  LiveTravelQuery,
  liveTravelQueryContext,
} from "./live-travel-query.svelte"
import { ProfileQuery, profileQueryContext } from "./profile-query.svelte"
import { SettingsQuery, settingsQueryContext } from "./settings-query.svelte"
import { TravelQuery, travelQueryContext } from "./travel-query.svelte"

/** Returns true if the device write succeeded. */
export async function optimisticUpdate<T>(options: {
  resource: ResourceReturn<T>
  optimisticFn: (current: T) => T
  updateFn: () => Promise<void>
}): Promise<boolean> {
  const { resource, optimisticFn, updateFn } = options

  const current = resource.current
  if (current) resource.mutate(optimisticFn(current))

  try {
    await updateFn()
    return true
  } catch (err) {
    if (current !== undefined) resource.mutate(current)
    console.error(err)
    toast.error(String(err))
    return false
  } finally {
    resource.refetch()
  }
}

export function setConfiguratorQueryContext() {
  keymapQueryContext.set(new KeymapQuery())
  travelQueryContext.set(new TravelQuery())
  liveTravelQueryContext.set(new LiveTravelQuery())
  settingsQueryContext.set(new SettingsQuery())
  // Profile query depends on all other queries.
  profileQueryContext.set(new ProfileQuery())
}
