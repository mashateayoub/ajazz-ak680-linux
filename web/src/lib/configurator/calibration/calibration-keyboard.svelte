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
  import { calibrationStateContext, FULL_TRAVEL_SHARE } from "./state.svelte"

  const { current: travel } = $derived(liveTravelQueryContext.get())
  const calibration = calibrationStateContext.get()
  const full = mmToUnits(keyboardContext.get().metadata.travel.max)
  const DONE = Math.round(full * FULL_TRAVEL_SHARE)

  $effect(() => calibration.record(travel))
</script>

<KeyboardEditorKeyboard>
  {#snippet keyGenerator(key)}
    {#if !travel}
      <KeyButton.Skeleton />
    {:else}
      {@const deepest = calibration.deepest.get(key) ?? 0}
      {@const done = calibration.step === "travel" && deepest >= DONE}
      <KeyButton.Root
        class={done
          ? "shadow-[0_0_0_0.07em_var(--signal),0_0_0.8em_-0.1em_var(--signal)]"
          : ""}
        press={travel[key] / full}
      >
        <span
          class="readout {travel[key] > 0
            ? 'font-semibold'
            : 'text-muted-foreground/60'}"
        >
          {displayTravel(travel[key])}
        </span>
        {#if calibration.step === "travel"}
          <!-- deepest point reached so far -->
          <div
            class="absolute inset-x-[0.5em] bottom-[0.42em] h-[0.12em] overflow-hidden rounded-full bg-black/30"
          >
            <div
              class="h-full rounded-full {done ? 'bg-signal' : 'bg-release'}"
              style:width="{Math.min(100, (100 * deepest) / DONE)}%"
            ></div>
          </div>
        {/if}
      </KeyButton.Root>
    {/if}
  {/snippet}
</KeyboardEditorKeyboard>
