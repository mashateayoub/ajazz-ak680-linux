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
  import type { MagnetismPreset } from "$lib/ajazz/protocol"
  import * as KeyboardEditor from "$lib/components/keyboard-editor"
  import { Button } from "$lib/components/ui/button"
  import * as Select from "$lib/components/ui/select"
  import { Toggle } from "$lib/components/ui/toggle"
  import {
    displayLayoutContext,
    performanceStateContext,
  } from "../context.svelte"
  import { PRESET_NAMES } from "../queries/changes"
  import { travelQueryContext } from "../queries/travel-query.svelte"

  const performanceState = performanceStateContext.get()
  const { keys } = $derived(performanceState)
  const allKeys = $derived(
    displayLayoutContext.get().displayKeys.map(({ key }) => key),
  )

  const travelQuery = travelQueryContext.get()
  const { current: mode } = $derived(travelQuery.mode)

  const PRESETS: { value: MagnetismPreset; hint: string }[] = [
    { value: "comfort", hint: "built in" },
    { value: "sensitive", hint: "built in" },
    { value: "gaming", hint: "built in" },
    { value: "custom", hint: "your per-key values" },
  ]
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
  <div class="flex items-center gap-2">
    <span class="text-sm font-medium">Preset</span>
    <Select.Root
      bind:value={
        () => mode?.preset ?? "",
        (v) =>
          mode && travelQuery.setMode({ ...mode, preset: v as MagnetismPreset })
      }
      disabled={!mode}
      type="single"
    >
      <Select.Trigger class="w-32" size="sm">
        {mode ? PRESET_NAMES[mode.preset] : "…"}
      </Select.Trigger>
      <Select.Content class="min-w-64">
        {#each PRESETS as p (p.value)}
          <Select.Item label={PRESET_NAMES[p.value]} value={p.value}>
            <span class="flex w-full items-baseline justify-between gap-4">
              {PRESET_NAMES[p.value]}
              <span class="text-xs text-muted-foreground">{p.hint}</span>
            </span>
          </Select.Item>
        {/each}
      </Select.Content>
    </Select.Root>
    <KeyboardEditor.LayoutDialog />
  </div>
</KeyboardEditor.Menubar>
