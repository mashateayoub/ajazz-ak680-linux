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
    LIGHT_EFFECTS,
    MAX_BRIGHTNESS,
    MAX_SPEED,
    type Lighting,
  } from "$lib/ajazz/protocol"
  import CommitSlider from "$lib/components/commit-slider.svelte"
  import FixedScrollArea from "$lib/components/fixed-scroll-area.svelte"
  import Switch from "$lib/components/switch.svelte"
  import * as Select from "$lib/components/ui/select"
  import * as ToggleGroup from "$lib/components/ui/toggle-group"
  import { cn, type WithoutChildren } from "$lib/utils"
  import type { HTMLAttributes } from "svelte/elements"
  import { settingsQueryContext } from "../queries/settings-query.svelte"

  const {
    class: className,
    ...props
  }: WithoutChildren<HTMLAttributes<HTMLDivElement>> = $props()

  const settingsQuery = settingsQueryContext.get()
  const { current: lighting } = $derived(settingsQuery.lighting)
  const shown = $derived(LIGHT_EFFECTS.find((e) => e.mode === lighting?.mode))

  const update = (patch: Partial<Lighting>) =>
    lighting && settingsQuery.setLighting({ ...lighting, ...patch })

  const toHex = (rgb: number[]) =>
    "#" + rgb.map((c) => c.toString(16).padStart(2, "0")).join("")
  const fromHex = (hex: string): Lighting["rgb"] => [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ]
  let colorTimer: ReturnType<typeof setTimeout> | undefined
  // a colour change still waiting for its debounce belongs to the profile
  // it was made in: drop it when the profile (and so the lighting) changes
  $effect(() => {
    void settingsQuery.lightingProfile
    return () => clearTimeout(colorTimer)
  })
  const ready = $derived(settingsQuery.lightingReady)
</script>

<div
  class={cn("mx-auto flex size-full max-w-3xl flex-col", className)}
  {...props}
>
  <FixedScrollArea class="flex flex-col gap-6 p-4">
    <div class="flex flex-col gap-2">
      <span class="text-sm font-semibold">Effect</span>
      <Select.Root
        bind:value={
          () => String(lighting?.mode ?? ""),
          (v) => update({ mode: Number(v), option: 0 })
        }
        disabled={!lighting || !ready}
        type="single"
      >
        <Select.Trigger class="w-64">
          {shown?.name ?? (lighting ? `Mode ${lighting.mode}` : "…")}
        </Select.Trigger>
        <Select.Content>
          {#each LIGHT_EFFECTS as e (e.mode)}
            <Select.Item value={String(e.mode)}>{e.name}</Select.Item>
          {/each}
        </Select.Content>
      </Select.Root>
    </div>

    {#if lighting && ready && shown && shown.mode !== 0}
      {#if shown.options}
        <div class="flex flex-col gap-2">
          <span class="text-sm font-semibold">
            {shown.mode === 13 ? "Picture" : "Direction"}
          </span>
          <ToggleGroup.Root
            bind:value={
              () => String(lighting.option),
              (v) => v !== "" && update({ option: Number(v) })
            }
            type="single"
            variant="outline"
          >
            {#each shown.options as label, i (i)}
              <ToggleGroup.Item class="px-3" value={String(i)}
                >{label}</ToggleGroup.Item
              >
            {/each}
          </ToggleGroup.Root>
        </div>
      {/if}

      {#if shown.mode !== 13}
        <CommitSlider
          bind:committed={
            () => lighting.brightness, (v) => update({ brightness: v })
          }
          display={(v) => `${v} / ${MAX_BRIGHTNESS}`}
          max={MAX_BRIGHTNESS}
          min={0}
          step={1}
          title="Brightness"
        />
      {/if}

      {#if shown.speed}
        <CommitSlider
          bind:committed={() => lighting.speed, (v) => update({ speed: v })}
          display={(v) => `${v} / ${MAX_SPEED}`}
          max={MAX_SPEED}
          min={0}
          step={1}
          title="Speed"
        />
      {/if}

      {#if shown.color}
        <Switch
          bind:checked={() => lighting.rainbow, (v) => update({ rainbow: v })}
          description="Cycle through all colours instead of using one colour."
          id="rainbow"
          title="Rainbow"
        />
        {#if !lighting.rainbow}
          <label class="flex items-center gap-3 text-sm font-semibold">
            Colour
            <input
              class="h-8 w-16 cursor-pointer rounded border bg-transparent"
              oninput={(e) => {
                const value = e.currentTarget.value
                clearTimeout(colorTimer)
                colorTimer = setTimeout(
                  () => update({ rgb: fromHex(value) }),
                  250,
                )
              }}
              type="color"
              value={toHex(lighting.rgb)}
            />
          </label>
        {/if}
      {/if}
    {/if}

    <p class="text-sm text-muted-foreground">
      Lighting belongs to the active profile. Music and screen-colour sync
      effects are not available in this app.
    </p>
  </FixedScrollArea>
</div>
