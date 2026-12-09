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
  import type { KeyTravel } from "$lib/ajazz/device"
  import { KeyMode, RAPID_TRIGGER } from "$lib/ajazz/protocol"
  import { KeyButton } from "$lib/components/key-button"
  import { displayTravel } from "$lib/distance"
  import type { WithoutChildrenOrChild } from "$lib/utils"
  import type { ComponentProps } from "svelte"

  const {
    travel,
    legend,
    live = 0,
    full,
    ...props
  }: WithoutChildrenOrChild<ComponentProps<typeof KeyButton>> & {
    travel: KeyTravel
    /** physical key name */
    legend?: string
    /** live depth, 0.01 mm */
    live?: number
    /** full travel, 0.01 mm */
    full: number
  } = $props()

  const MODE_LABELS: Record<number, string> = {
    [KeyMode.DKS]: "DKS",
    [KeyMode.MT]: "MT",
    [KeyMode.TGL_HOLD]: "TGL",
    [KeyMode.TGL_DOTS]: "TGL",
    [KeyMode.GAMEPAD]: "PAD",
    [KeyMode.SNAP]: "SNAP",
  }
  const rt = $derived((travel.mode & RAPID_TRIGGER) !== 0)
  const modeLabel = $derived(MODE_LABELS[travel.mode & 0x7f])
  const pct = (v: number) => `${Math.max(0, Math.min(100, (100 * v) / full))}%`
</script>

<KeyButton press={live / full} {...props}>
  {#if legend}
    <div
      class="absolute top-[0.32em] left-[0.42em] max-w-[70%] truncate text-[0.5em] leading-none font-medium opacity-60"
    >
      {legend}
    </div>
  {/if}
  <div class="-ml-[0.3em] readout text-[0.8em] leading-none font-semibold">
    {displayTravel(travel.actuation, travel.actuation % 10 === 0 ? 1 : 2)}
  </div>
  <div class="mt-[0.28em] flex h-[0.95em] items-center gap-[0.2em]">
    {#if rt}
      <div
        class="rounded-[0.2em] bg-signal px-[0.3em] py-[0.08em] text-[0.46em] leading-none font-bold tracking-wider text-primary-foreground"
      >
        RT
      </div>
    {/if}
    {#if modeLabel}
      <div
        class="rounded-[0.2em] border border-current px-[0.25em] py-[0.05em] text-[0.44em] leading-none font-semibold tracking-wider opacity-70"
      >
        {modeLabel}
      </div>
    {/if}
  </div>
  <!-- depth gauge: live fill, actuation (signal) and release (amber) marks, dead zone -->
  <div
    aria-hidden="true"
    class="absolute top-[0.42em] right-[0.36em] bottom-[0.62em] w-[0.2em] rounded-full bg-black/35"
  >
    <div
      class="absolute inset-x-0 bottom-0 rounded-b-full bg-deadzone/70"
      style:height={pct(travel.deadZone)}
    ></div>
    <div
      class="absolute inset-x-0 top-0 rounded-full bg-signal shadow-[0_0_0.3em_var(--signal)] transition-[height] duration-75"
      style:height={pct(live)}
    ></div>
    {#if !rt}
      <div
        class="absolute -inset-x-[0.1em] h-[0.06em] bg-release"
        style:top={pct(travel.release)}
      ></div>
    {/if}
    <div
      class="absolute -inset-x-[0.14em] h-[0.08em] rounded-full bg-signal"
      style:top={pct(travel.actuation)}
    ></div>
  </div>
</KeyButton>
