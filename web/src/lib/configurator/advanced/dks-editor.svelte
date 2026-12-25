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
    ArrowDownToLineIcon,
    ArrowUpFromLineIcon,
    ArrowUpIcon,
    PlusIcon,
    XIcon,
  } from "@lucide/svelte"
  import {
    DKS_STAGES,
    DksAction,
    holdsAfter,
    toggleHold,
    toggleTap,
    type DksBinding,
    type DksStages,
  } from "$lib/ajazz/advanced"
  import { KC_NONE } from "$lib/ajazz/protocol"
  import { KeycodeButton } from "$lib/components/keycode-button"
  import { Button } from "$lib/components/ui/button"
  import { getKeycodeMetadata } from "$lib/keycodes"
  import { unitToStyle } from "$lib/ui"
  import type { AdvancedSlot } from "../context.svelte"

  let {
    bindings,
    slot = $bindable(),
    onChange,
  }: {
    bindings: DksBinding[]
    /** the binding whose key is being picked */
    slot: AdvancedSlot | null
    onChange: (bindings: DksBinding[]) => void
  } = $props()

  const STAGES = [
    { name: "Press", title: "Passes the start depth", icon: ArrowDownIcon },
    { name: "Bottom", title: "Bottoms out", icon: ArrowDownToLineIcon },
    { name: "Lift", title: "Leaves the bottom", icon: ArrowUpFromLineIcon },
    { name: "Release", title: "Rises past the start depth", icon: ArrowUpIcon },
  ]

  const update = (i: number, patch: Partial<DksBinding>) =>
    onChange(bindings.map((b, j) => (j === i ? { ...b, ...patch } : b)))

  const active = (s: DksStages, i: number) =>
    s[i] !== DksAction.NONE || holdsAfter(s, i - 1)
</script>

<div class="grid gap-2">
  <div class="grid grid-cols-[3.5rem_1fr_2rem] items-end gap-3 px-[9px]">
    <span></span>
    <div class="grid grid-cols-4">
      {#each STAGES as s (s.name)}
        <div
          class="grid justify-items-center gap-1 text-xs text-muted-foreground"
          title={s.title}
        >
          <s.icon class="size-4" />
          {s.name}
        </div>
      {/each}
    </div>
  </div>
  {#each bindings as b, i (i)}
    {@const empty = b.keycode === KC_NONE}
    {@const name = empty ? `key ${i + 1}` : getKeycodeMetadata(b.keycode).name}
    <div
      class="grid grid-cols-[3.5rem_1fr_2rem] items-center gap-3 rounded-lg border p-2 {slot ===
      i
        ? 'border-signal/60 bg-signal/10'
        : 'bg-card/60'}"
    >
      <span class="text-sm" style={unitToStyle()}>
        {#if empty}
          <button
            aria-label="Choose key {i + 1}"
            class="grid size-full place-items-center rounded-md border border-dashed text-muted-foreground hover:border-signal/50"
            onclick={() => (slot = slot === i ? null : i)}
          >
            <PlusIcon class="size-4" />
          </button>
        {:else}
          <KeycodeButton
            aria-label="Change {name}"
            keycode={b.keycode}
            onclick={() => (slot = slot === i ? null : i)}
          />
        {/if}
      </span>
      <div class="relative grid grid-cols-4" class:opacity-40={empty}>
        <!-- between two stages: hold the key over that part of the stroke -->
        {#each { length: DKS_STAGES - 1 }, s (s)}
          {@const held = holdsAfter(b.stages, s)}
          <button
            aria-label="Hold {name} from {STAGES[s].name} to {STAGES[s + 1]
              .name}"
            aria-pressed={held}
            class="group absolute top-1/2 h-7 w-1/4 -translate-y-1/2 px-3"
            disabled={empty}
            onclick={() => update(i, { stages: toggleHold(b.stages, s) })}
            style:left="{12.5 + 25 * s}%"
          >
            <span
              class="block rounded-full transition-all {held
                ? 'h-2.5 bg-signal'
                : 'h-1 bg-border group-hover:bg-signal/40'} {held &&
              b.stages[s] === DksAction.HOLD_ON
                ? '-mr-6'
                : ''}"
            ></span>
          </button>
        {/each}
        {#each { length: DKS_STAGES }, s (s)}
          {@const starts = holdsAfter(b.stages, s)}
          <button
            aria-label="Tap {name} at {STAGES[s].name}"
            aria-pressed={b.stages[s] === DksAction.TAP}
            class="relative z-10 size-6 place-self-center rounded-full border-2 transition-colors {b
              .stages[s] === DksAction.TAP
              ? 'border-signal bg-signal shadow-[0_0_8px_var(--signal)]'
              : active(b.stages, s)
                ? 'border-signal bg-(--ambient-base)'
                : 'border-border bg-(--ambient-base) hover:border-signal/50'}"
            disabled={empty || starts}
            onclick={() => update(i, { stages: toggleTap(b.stages, s) })}
          ></button>
        {/each}
      </div>
      {#if !empty}
        <Button
          aria-label="Remove {name}"
          onclick={() => update(i, { keycode: KC_NONE, stages: [0, 0, 0, 0] })}
          size="icon-sm"
          variant="ghost"><XIcon /></Button
        >
      {/if}
    </div>
  {/each}
  <p class="text-xs text-muted-foreground">
    Click a circle to tap the key at that moment, or the line between two to
    hold it over that part of the stroke.
  </p>
</div>
