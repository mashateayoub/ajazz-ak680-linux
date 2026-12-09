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
  import * as KeyButton from "$lib/components/key-button"
  import { KeyboardEditorKeyboard } from "$lib/components/keyboard-editor"
  import { displayTravel, mmToUnits } from "$lib/distance"
  import { keyboardContext } from "$lib/keyboard"
  import { liveTravelQueryContext } from "../queries/live-travel-query.svelte"
  import { calibrationStateContext } from "./state.svelte"

  const { current: travel } = $derived(liveTravelQueryContext.get().travel)
  const calibration = calibrationStateContext.get()
  const full = mmToUnits(keyboardContext.get().metadata.travel.max)
  const DONE = Math.round(full * 0.85)

  $effect(() => calibration.record(travel))
</script>

<KeyboardEditorKeyboard>
  {#snippet keyGenerator(key)}
    {#if !travel}
      <KeyButton.Skeleton />
    {:else}
      {@const pct = Math.min(100, (100 * travel[key]) / full)}
      {@const deepest = calibration.deepest.get(key) ?? 0}
      <KeyButton.Root
        class={[
          "relative overflow-hidden",
          calibration.step === "travel" &&
            deepest >= DONE &&
            "ring-2 ring-green-500",
        ]
          .filter(Boolean)
          .join(" ")}
      >
        <span
          class="pointer-events-none absolute inset-x-0 bottom-0 bg-primary/25"
          style:height="{pct}%"
        ></span>
        <span class="relative">{displayTravel(travel[key])}</span>
      </KeyButton.Root>
    {/if}
  {/snippet}
</KeyboardEditorKeyboard>
