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
    ...props
  }: WithoutChildrenOrChild<ComponentProps<typeof KeyButton>> & {
    travel: KeyTravel
  } = $props()

  const MODE_LABELS: Record<number, string> = {
    [KeyMode.DKS]: "DKS",
    [KeyMode.MT]: "MT",
    [KeyMode.TGL_HOLD]: "TGL",
    [KeyMode.TGL_DOTS]: "TGL",
    [KeyMode.GAMEPAD]: "Pad",
    [KeyMode.SNAP]: "Snap",
  }
  const rt = $derived((travel.mode & RAPID_TRIGGER) !== 0)
  const modeLabel = $derived(MODE_LABELS[travel.mode & 0x7f])
</script>

<KeyButton size="sm" {...props}>
  <span>{displayTravel(travel.actuation)}</span>
  {#if rt}
    <span class="text-primary">
      RT {displayTravel(travel.rtPress)}/{displayTravel(travel.rtRelease)}
    </span>
  {/if}
  {#if modeLabel}
    <span class="text-muted-foreground">{modeLabel}</span>
  {/if}
</KeyButton>
