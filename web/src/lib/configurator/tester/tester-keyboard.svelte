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
  import { mmToUnits } from "$lib/distance"
  import { keyboardContext } from "$lib/keyboard"
  import { FULL_TRAVEL_SHARE } from "../calibration/state.svelte"
  import { liveTravelQueryContext } from "../queries/live-travel-query.svelte"
  import { keyTesterContext } from "./state.svelte"

  const { metadata } = keyboardContext.get()
  const liveQuery = liveTravelQueryContext.get()
  const tester = keyTesterContext.get()
  const full = mmToUnits(metadata.travel.max)
</script>

<KeyboardEditorKeyboard>
  {#snippet keyGenerator(key)}
    {@const live = liveQuery.current?.[key] ?? 0}
    {@const share = Math.min(1, (tester.deepest.get(key) ?? 0) / full)}
    {@const presses = tester.presses.get(key) ?? 0}
    {@const chatter = tester.chatter.has(key)}
    <KeyButton.Root
      aria-label="{metadata.keyNames[String(key)] ??
        `key ${key}`}: {presses} presses"
      class={chatter
        ? "shadow-[0_0_0_0.09em_var(--destructive)]"
        : tester.key === key
          ? "shadow-[0_0_0_0.07em_var(--signal)]"
          : ""}
      onclick={() => (tester.key = key)}
      press={live / full}
    >
      <!-- deepest point so far: amber while filling, green at full travel -->
      <div
        class="pointer-events-none absolute inset-[0.12em] overflow-hidden rounded-[inherit]"
      >
        <div
          class="absolute inset-x-0 top-0 transition-[height] duration-75 {share >=
          FULL_TRAVEL_SHARE
            ? 'bg-signal/45'
            : 'bg-release/40'}"
          style:height="{100 * share}%"
        ></div>
        <div
          class="absolute inset-x-0 top-0 border-b-[0.07em] border-foreground/70 transition-[height] duration-75"
          class:opacity-0={live === 0}
          style:height="{Math.min(100, (100 * live) / full)}%"
        ></div>
      </div>
      <span class="relative truncate font-medium"
        >{metadata.keyNames[String(key)] ?? key}</span
      >
      {#if presses > 0}
        <span class="relative readout text-[0.6em] leading-none opacity-80"
          >{presses}×</span
        >
      {/if}
    </KeyButton.Root>
  {/snippet}
</KeyboardEditorKeyboard>
