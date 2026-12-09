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
  import { cn, type WithoutChildren } from "$lib/utils"
  import { tick } from "svelte"
  import type { HTMLAttributes } from "svelte/elements"
  import { Slider } from "./ui/slider"

  let {
    class: className,
    disabled,
    title,
    description,
    min,
    max,
    step,
    committed = $bindable(),
    value = $bindable(0),
    accent,
    display,
    onCommit,
    onDraft,
    ...props
  }: WithoutChildren<HTMLAttributes<HTMLDivElement>> & {
    disabled?: boolean
    title: string
    description?: string
    min?: number
    max?: number
    step?: number
    committed?: number
    /** the live (uncommitted) position while dragging */
    value?: number
    /** CSS colour for the swatch, range and thumb mark */
    accent?: string
    display?: (v: number) => string
    onCommit?: (v: number) => void
    /** the position while the user drags; undefined once it is committed */
    onDraft?: (v: number | undefined) => void
  } = $props()

  $effect(() => {
    if (committed !== undefined) {
      value = committed
    }
  })

  // Only the user's drag or arrow keys are drafts. The slider also reports
  // changes it makes itself (clamping to `min` when the selection changes),
  // which must not show up as a preview.
  let interacting = false
  const SLIDER_KEYS = [
    "ArrowLeft",
    "ArrowRight",
    "ArrowUp",
    "ArrowDown",
    "Home",
    "End",
    "PageUp",
    "PageDown",
  ]
  const onKey = (e: KeyboardEvent) => {
    if (SLIDER_KEYS.includes(e.key)) interacting = true
  }
  const onPointer = (e: PointerEvent) => {
    if (e.button === 0) interacting = true
  }
</script>

<div
  class={cn("flex flex-col", className)}
  style:--slider-accent={accent}
  {...props}
>
  <div class={cn("grid gap-0.5 text-wrap", disabled && "opacity-50")}>
    <div class="flex items-baseline justify-between gap-3">
      <span
        class="flex items-center gap-2 font-display text-xs font-semibold tracking-[0.12em] uppercase"
      >
        {#if accent}
          <span class="size-2 rounded-[2px]" style:background={accent}></span>
        {/if}
        {title}
      </span>
      <span class="readout text-lg leading-none font-medium tabular-nums">
        {display?.(value) ?? value}
      </span>
    </div>
    {#if description}
      <span class="text-xs text-muted-foreground">{description}</span>
    {/if}
  </div>
  <Slider
    bind:value
    class="mt-3"
    {disabled}
    {min}
    {max}
    onkeydowncapture={onKey}
    onpointerdowncapture={onPointer}
    onfocusout={() => (interacting = false)}
    onValueChange={(v) => interacting && onDraft?.(v)}
    onValueCommit={(v) => {
      interacting = false
      committed = v
      onCommit?.(v)
      onDraft?.(undefined)
      // if the owner rejected the value, `committed` didn't change and the
      // effect above won't run: put the thumb back where it really is
      void tick().then(() => {
        if (committed !== undefined) value = committed
      })
    }}
    {step}
    type="single"
  />
</div>
