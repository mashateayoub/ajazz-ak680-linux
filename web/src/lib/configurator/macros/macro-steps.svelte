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
    ArrowDownIcon,
    ArrowUpIcon,
    ChevronDownIcon,
    ChevronUpIcon,
    MousePointer2Icon,
    TimerIcon,
    XIcon,
  } from "@lucide/svelte"
  import type { MacroEvent } from "$lib/ajazz/macros"
  import { hidKeycode, packKeycode } from "$lib/ajazz/protocol"
  import { Button } from "$lib/components/ui/button"
  import { Input } from "$lib/components/ui/input"
  import { getKeycodeMetadata } from "$lib/keycodes"

  const {
    events,
    disabled,
    onChange,
  }: {
    events: MacroEvent[]
    disabled: boolean
    /** the new list; may be refused, then `events` stays */
    onChange: (events: MacroEvent[]) => void
  } = $props()

  const name = (e: MacroEvent) => {
    switch (e.type) {
      case "key":
        return getKeycodeMetadata(hidKeycode(e.usage)).name.replaceAll(
          "\n",
          " ",
        )
      case "button":
        return getKeycodeMetadata(
          packKeycode([1, 0, 240 + e.button, 0]),
        ).name.replaceAll("\n", " ")
      case "move":
        return `Move ${e.dx}, ${e.dy}`
      case "pause":
        return "Pause"
    }
  }

  function setDelay(i: number, input: HTMLInputElement) {
    const min = events[i].type === "pause" ? 1 : 0
    const delay = Math.min(
      0xffff,
      Math.max(min, Math.round(Number(input.value)) || 0),
    )
    input.value = String(delay)
    onChange(events.map((e, j) => (j === i ? { ...e, delay } : e)))
  }
  function move(i: number, by: -1 | 1) {
    const out = [...events]
    ;[out[i], out[i + by]] = [out[i + by], out[i]]
    onChange(out)
  }
</script>

<ol class="@container grid gap-1">
  {#each events as e, i (i)}
    <li
      class="group grid grid-cols-[1.5rem_minmax(2.5rem,1fr)_auto_auto] items-center gap-1 rounded-md border bg-card/60 py-1 pr-1 pl-2 @xs:gap-2"
    >
      {#if e.type === "move"}
        <MousePointer2Icon class="size-4 text-muted-foreground" />
      {:else if e.type === "pause"}
        <TimerIcon class="size-4 text-muted-foreground" />
      {:else if e.down}
        <ArrowDownIcon aria-label="Press" class="size-4 text-signal" />
      {:else}
        <ArrowUpIcon aria-label="Release" class="size-4 text-release" />
      {/if}
      <span class="truncate font-medium">{name(e)}</span>
      <span
        class="flex items-center gap-1 text-xs text-muted-foreground @xs:gap-1.5"
      >
        <span class="hidden @xs:inline">then</span>
        <Input
          aria-label="Pause after step {i + 1}, ms"
          class="h-7 w-15 text-right text-foreground @xs:w-20"
          {disabled}
          max={0xffff}
          min={0}
          onchange={(ev) => setDelay(i, ev.currentTarget)}
          type="number"
          value={e.delay}
        />
        ms
      </span>
      <span class="flex">
        <Button
          aria-label="Move step {i + 1} up"
          disabled={disabled || i === 0}
          onclick={() => move(i, -1)}
          size="icon-xs"
          variant="ghost"><ChevronUpIcon /></Button
        >
        <Button
          aria-label="Move step {i + 1} down"
          disabled={disabled || i === events.length - 1}
          onclick={() => move(i, 1)}
          size="icon-xs"
          variant="ghost"><ChevronDownIcon /></Button
        >
        <Button
          aria-label="Remove step {i + 1}"
          {disabled}
          onclick={() => onChange(events.filter((_, j) => j !== i))}
          size="icon-xs"
          variant="ghost"><XIcon /></Button
        >
      </span>
    </li>
  {/each}
</ol>
