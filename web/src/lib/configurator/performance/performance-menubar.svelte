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
  import * as KeyboardEditor from "$lib/components/keyboard-editor"
  import { Button } from "$lib/components/ui/button"
  import { Toggle } from "$lib/components/ui/toggle"
  import {
    displayLayoutContext,
    performanceStateContext,
  } from "../context.svelte"

  const performanceState = performanceStateContext.get()
  const { keys } = $derived(performanceState)
  const allKeys = $derived(
    displayLayoutContext.get().displayKeys.map(({ key }) => key),
  )
</script>

<KeyboardEditor.Menubar>
  <div class="flex items-center gap-2">
    <Button
      disabled={allKeys.every((key) => keys.has(key))}
      onclick={() => allKeys.forEach((key) => keys.add(key))}
      size="sm"
      variant="outline">Select All</Button
    >
    <Button
      disabled={keys.size === 0}
      onclick={() => performanceState.keys.clear()}
      size="sm"
      variant="outline"
    >
      Deselect All
    </Button>
    <Toggle
      bind:pressed={performanceState.showKeymap}
      size="sm"
      variant="outline"
    >
      Show Keymap
    </Toggle>
  </div>
  <KeyboardEditor.LayoutDialog />
</KeyboardEditor.Menubar>
