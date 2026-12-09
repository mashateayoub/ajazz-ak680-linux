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
  import {
    displayLayoutContext,
    type DisplayLayout,
  } from "$lib/configurator/context.svelte"
  import { unitToEM, unitToStyle } from "$lib/ui"
  import { cn, type WithoutChildren } from "$lib/utils"
  import type { Snippet } from "svelte"
  import type { HTMLAttributes } from "svelte/elements"

  const {
    class: className,
    displayLayout = displayLayoutContext.get(),
    keyGenerator,
    ...props
  }: WithoutChildren<HTMLAttributes<HTMLDivElement>> & {
    displayLayout?: DisplayLayout
    keyGenerator?: Snippet<[number]>
  } = $props()

  let containerWidth = $state(0)
  let containerHeight = $state(0)

  const fontSize = $derived(
    Math.min(
      // + 1em for the plate around the keys
      containerWidth / (unitToEM(displayLayout.width) + 1),
      containerHeight / (unitToEM(displayLayout.height) + 1),
    ),
  )
</script>

<div class={cn("flex-1 bench-grid p-6 select-none", className)} {...props}>
  <div
    bind:clientWidth={containerWidth}
    bind:clientHeight={containerHeight}
    class="relative h-full"
    style:font-size="{fontSize}px"
  >
    {#if fontSize > 0}
      <div class="absolute inset-0 grid place-items-center">
        <!-- the plate: keys sit on a recessed tray -->
        <div
          class="rounded-[0.9em] bg-linear-to-b from-black/25 to-black/10 p-[0.45em] shadow-[inset_0_0.1em_0.4em_rgb(0_0_0/0.35),0_0_0_1px_var(--border)] dark:from-black/45 dark:to-black/20"
        >
          <div
            class="relative"
            style={unitToStyle(displayLayout.width, displayLayout.height)}
          >
            {#each displayLayout.displayKeys as { key, w, h, x, y }, i (i)}
              <!-- entrance sweeps left to right like a scan -->
              <div
                class="absolute animate-rise p-[0.09em]"
                style="{unitToStyle(w, h, x, y)} animation-delay: {Math.round(
                  x * 22 + y * 14,
                )}ms;"
              >
                {@render keyGenerator?.(key)}
              </div>
            {/each}
          </div>
        </div>
      </div>
    {/if}
  </div>
</div>
