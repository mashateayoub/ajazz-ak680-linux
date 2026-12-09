<!--
This program is free software: you can redistribute it and/or modify it under
the terms of the GNU General Public License as published by the Free Software
Foundation, either version 3 of the License, or (at your option) any later
version.

This program is distributed in the hope that it will be useful, but WITHOUT
ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS
FOR A PARTICULAR PURPOSE. See the GNU General Public License for more
details.

You should have received a copy of the GNU General Public License along with
this program. If not, see <https://www.gnu.org/licenses/>.
-->

<script lang="ts">
  import * as Sidebar from "$lib/components/ui/sidebar"
  import { Tabs } from "bits-ui"
  import { globalStateContext } from "../context.svelte"
  import { sidebarTabGroups } from "../lib/layout"

  const { tab } = $derived(globalStateContext.get())
</script>

{#each sidebarTabGroups as { group, tabs } (group)}
  <Sidebar.Group>
    <Sidebar.GroupLabel
      class="truncate font-display text-[10px] tracking-[0.2em] uppercase"
    >
      {group}
    </Sidebar.GroupLabel>
    <Sidebar.Menu>
      {#each tabs as { label, value, icon: Icon } (value)}
        <Sidebar.MenuItem>
          <Tabs.Trigger {value}>
            {#snippet child({ props })}
              <Sidebar.MenuButton
                class="relative transition-colors before:absolute before:inset-y-1.5 before:left-0 before:w-0.5 before:scale-y-0 before:rounded-full before:bg-signal before:transition-transform data-active:text-signal data-active:before:scale-y-100 [&>svg]:transition-colors"
                isActive={tab === value}
                tooltipContent={label}
                {...props}
              >
                <Icon />
                <span>{label}</span>
              </Sidebar.MenuButton>
            {/snippet}
          </Tabs.Trigger>
        </Sidebar.MenuItem>
      {/each}
    </Sidebar.Menu>
  </Sidebar.Group>
{/each}
