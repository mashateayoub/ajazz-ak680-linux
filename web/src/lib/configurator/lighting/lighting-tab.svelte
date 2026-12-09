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
  import * as KeyboardEditor from "$lib/components/keyboard-editor"
  import Switch from "$lib/components/switch.svelte"
  import * as ToggleGroup from "$lib/components/ui/toggle-group"
  import type { WithoutChildren } from "$lib/utils"
  import type { ComponentProps } from "svelte"
  import { settingsQueryContext } from "../queries/settings-query.svelte"
  import LightingPreview from "./lighting-preview.svelte"

  const {
    ...props
  }: WithoutChildren<ComponentProps<typeof KeyboardEditor.Root>> = $props()

  const SWATCHES: [number, number, number][] = [
    [255, 0, 0],
    [255, 96, 0],
    [255, 208, 0],
    [0, 255, 64],
    [0, 255, 208],
    [0, 96, 255],
    [160, 0, 255],
    [255, 0, 160],
    [255, 255, 255],
  ]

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

  // radio-group keyboard pattern: one Tab stop, arrows move and select
  const activeIndex = $derived(
    LIGHT_EFFECTS.findIndex((e) => e.mode === lighting?.mode),
  )
  const onEffectKey = (ev: KeyboardEvent, i: number) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[
      ev.key
    ]
    if (!step) return
    ev.preventDefault()
    const n = LIGHT_EFFECTS.length
    const next = (i + step + n) % n
    const el = (
      ev.currentTarget as HTMLElement
    ).parentElement?.querySelector<HTMLElement>(`[data-effect-index="${next}"]`)
    el?.focus()
    update({ mode: LIGHT_EFFECTS[next].mode, option: 0 })
  }
</script>

<KeyboardEditor.Root {...props}>
  <KeyboardEditor.Pane>
    <LightingPreview {lighting} />
    <KeyboardEditor.Menubar>
      <span class="text-xs text-muted-foreground">
        Preview: the keyboard draws its own animation, which can differ.
        Lighting belongs to the active profile.
      </span>
      <KeyboardEditor.LayoutDialog />
    </KeyboardEditor.Menubar>
  </KeyboardEditor.Pane>
  <KeyboardEditor.Handle />
  <KeyboardEditor.Pane>
    <div
      class="mx-auto grid size-full max-w-7xl grid-cols-[minmax(0,1fr)_minmax(20rem,24rem)] gap-6 p-4"
    >
      <!-- effect gallery -->
      <FixedScrollArea class="pr-3">
        <h2
          class="mb-3 font-display text-xs font-semibold tracking-[0.2em] text-muted-foreground uppercase"
        >
          Effect
        </h2>
        <div
          class="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-2"
          role="radiogroup"
          aria-label="Lighting effect"
        >
          {#each LIGHT_EFFECTS as e, i (e.mode)}
            {@const active = lighting?.mode === e.mode}
            <button
              aria-checked={active}
              data-effect-index={i}
              onkeydown={(ev) => onEffectKey(ev, i)}
              tabindex={active || (activeIndex < 0 && i === 0) ? 0 : -1}
              class="group flex items-center gap-2.5 rounded-md border px-3 py-2.5 text-left text-sm transition-all hover:-translate-y-px hover:border-signal/40 disabled:pointer-events-none disabled:opacity-50 {active
                ? 'border-signal/60 bg-signal/10 text-signal shadow-[0_0_14px_-6px_var(--signal)]'
                : 'bg-card/60'}"
              disabled={!lighting || !ready}
              onclick={() => !active && update({ mode: e.mode, option: 0 })}
              role="radio"
            >
              <span
                class="readout text-[10px] {active
                  ? 'text-signal'
                  : 'text-muted-foreground'}"
                >{String(e.mode).padStart(2, "0")}</span
              >
              <span class="truncate font-medium">{e.name}</span>
            </button>
          {/each}
        </div>
      </FixedScrollArea>

      <!-- parameters -->
      <FixedScrollArea class="flex flex-col gap-5 pr-3">
        {#if lighting && ready && shown && shown.mode !== 0}
          {#if shown.options}
            <div class="flex flex-col gap-2">
              <span
                class="font-display text-xs font-semibold tracking-[0.12em] uppercase"
              >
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
              accent="var(--signal)"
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
              accent="var(--signal)"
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
              bind:checked={
                () => lighting.rainbow, (v) => update({ rainbow: v })
              }
              description="Cycle through all colours instead of one."
              id="rainbow"
              title="Rainbow"
            />
            {#if !lighting.rainbow}
              <div class="flex flex-col gap-2">
                <span
                  class="font-display text-xs font-semibold tracking-[0.12em] uppercase"
                >
                  Colour
                </span>
                <div class="flex flex-wrap items-center gap-2">
                  {#each SWATCHES as sw (sw.join())}
                    {@const on = sw.every((c, i) => c === lighting.rgb[i])}
                    <button
                      aria-label="colour {toHex(sw)}"
                      class="size-7 rounded-md border border-white/10 transition-transform hover:scale-110 {on
                        ? 'ring-2 ring-foreground ring-offset-2 ring-offset-background'
                        : ''}"
                      onclick={() => {
                        // the swatch wins over a custom colour still debouncing
                        clearTimeout(colorTimer)
                        update({ rgb: sw })
                      }}
                      style:background={toHex(sw)}
                      style:box-shadow="0 0 12px -3px {toHex(sw)}"
                    ></button>
                  {/each}
                  <label
                    class="relative size-7 cursor-pointer overflow-hidden rounded-md border bg-[conic-gradient(red,yellow,lime,cyan,blue,magenta,red)]"
                    title="Custom colour"
                  >
                    <input
                      class="absolute inset-0 cursor-pointer opacity-0"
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
                  <span class="ml-1 readout text-xs text-muted-foreground">
                    {toHex(lighting.rgb).toUpperCase()}
                  </span>
                </div>
              </div>
            {/if}
          {/if}
        {:else if lighting?.mode === 0}
          <p class="text-sm text-muted-foreground">Lighting is off.</p>
        {/if}
        <p class="text-xs text-muted-foreground">
          Music and screen-colour sync effects are not available in this app.
        </p>
      </FixedScrollArea>
    </div>
  </KeyboardEditor.Pane>
</KeyboardEditor.Root>
