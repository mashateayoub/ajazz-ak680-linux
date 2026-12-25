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
  import { RAPID_TRIGGER } from "$lib/ajazz/protocol"
  import DistanceSlider from "$lib/components/distance-slider.svelte"
  import FixedScrollArea from "$lib/components/fixed-scroll-area.svelte"
  import { Button } from "$lib/components/ui/button"
  import { Switch } from "$lib/components/ui/switch"
  import { mmToUnits } from "$lib/distance"
  import { keyboardContext } from "$lib/keyboard"
  import { performanceStateContext } from "../context.svelte"
  import { PRESET_NAMES } from "../queries/changes"
  import { travelQueryContext } from "../queries/travel-query.svelte"
  import TravelScope from "./travel-scope.svelte"

  const perf = performanceStateContext.get()
  const { keys } = $derived(perf)
  const limits = keyboardContext.get().metadata.travel

  const travelQuery = travelQueryContext.get()
  const { current: travel } = $derived(travelQuery.travel)
  const { current: mode } = $derived(travelQuery.mode)

  const selected = $derived([...keys])
  const first = $derived(
    selected.length > 0 && travel ? travel[selected[0]] : undefined,
  )
  const disabled = $derived(first === undefined)
  const rtEnabled = $derived(
    first !== undefined && (first.mode & RAPID_TRIGGER) !== 0,
  )
  // a mixed selection shows the controls of both modes
  const isRt = (k: number) => !!travel && (travel[k].mode & RAPID_TRIGGER) !== 0
  const anyRt = $derived(selected.some(isRt))
  const anyFixed = $derived(selected.some((k) => !isRt(k)))

  const travelMin = mmToUnits(0.1)
  const travelMax = mmToUnits(limits.changeMax)
  const step = mmToUnits(limits.step)
</script>

<div
  class="grid size-full grid-cols-[minmax(0,1fr)_minmax(20rem,25rem)] gap-4 p-4"
>
  <TravelScope />
  <FixedScrollArea class="flex flex-col gap-5 pr-3">
    {#if mode && mode.preset !== "custom"}
      <div
        class="flex items-center gap-3 rounded-lg border border-release/50 bg-release/10 p-3 text-xs"
        role="status"
      >
        <p class="flex-1">
          The <b>{PRESET_NAMES[mode.preset]}</b> preset sets the travel of every key.
          The values below are used only with the Custom preset.
        </p>
        <Button
          onclick={() => travelQuery.setMode({ ...mode, preset: "custom" })}
          size="sm"
          variant="outline">Use Custom</Button
        >
      </div>
    {/if}
    <!-- Rapid Trigger: the headline switch -->
    <label
      class="group flex cursor-pointer items-center gap-3 rounded-lg border p-3 transition-colors {rtEnabled
        ? 'border-signal/50 bg-signal/10'
        : 'bg-card/60'} {disabled ? 'pointer-events-none opacity-50' : ''}"
    >
      <div class="grid flex-1 gap-0.5">
        <span
          class="font-display text-sm font-semibold tracking-[0.12em] uppercase"
        >
          Rapid Trigger
        </span>
        <span class="text-xs text-muted-foreground">
          Press and release follow the key's direction, not fixed depths.
        </span>
      </div>
      <Switch
        bind:checked={
          () => rtEnabled, (v) => travelQuery.setRapidTrigger(selected, v)
        }
        {disabled}
      />
    </label>

    <DistanceSlider
      accent="var(--signal)"
      bind:committed={
        () => first?.actuation ?? 200,
        (v) => travelQuery.set(selected, { actuation: v })
      }
      onDraft={(v) => (perf.draft.actuation = v)}
      description={anyRt && !anyFixed
        ? "Rapid Trigger works below this depth; above it the key is always released."
        : "How deep the key goes before a press registers."}
      {disabled}
      max={travelMax}
      min={travelMin}
      {step}
      title={anyRt && !anyFixed ? "Rapid Trigger start" : "Actuation point"}
    />
    {#if anyRt}
      <div class="grid animate-tab-in gap-5">
        <DistanceSlider
          accent="var(--signal)"
          bind:committed={
            () => first?.rtPress ?? 50,
            (v) => travelQuery.set(selected, { rtPress: v })
          }
          onDraft={(v) => (perf.draft.rtPress = v)}
          description="Downward movement that registers a new press."
          {disabled}
          max={mmToUnits(limits.rtMax)}
          min={mmToUnits(limits.rtMin)}
          step={1}
          title="Press sensitivity"
        />
        <DistanceSlider
          accent="var(--release)"
          bind:committed={
            () => first?.rtRelease ?? 50,
            (v) => travelQuery.set(selected, { rtRelease: v })
          }
          onDraft={(v) => (perf.draft.rtRelease = v)}
          description="Upward movement that registers a release."
          {disabled}
          max={mmToUnits(limits.rtMax)}
          min={mmToUnits(limits.rtMin)}
          step={1}
          title="Release sensitivity"
        />
      </div>
    {/if}
    {#if anyFixed || disabled}
      <DistanceSlider
        accent="var(--release)"
        bind:committed={
          () => first?.release ?? 200,
          (v) => travelQuery.set(selected, { release: v })
        }
        onDraft={(v) => (perf.draft.release = v)}
        description="The key releases once it rises above this depth."
        {disabled}
        max={travelMax}
        min={travelMin}
        {step}
        title="Release point"
      />
    {/if}
    <DistanceSlider
      accent="var(--deadzone)"
      bind:committed={
        () => first?.deadZone ?? 30,
        (v) => travelQuery.set(selected, { deadZone: v })
      }
      onDraft={(v) => (perf.draft.deadZone = v)}
      description="Ignored travel at the bottom, so bottoming out cannot cause stray releases."
      {disabled}
      max={mmToUnits(limits.deadZoneMax)}
      min={0}
      step={mmToUnits(limits.deadZoneStep)}
      title="Bottom dead zone"
    />
    <p class="text-xs text-muted-foreground">
      {#if disabled}
        Select keys on the board (drag to select several) to edit them.
      {:else}
        Editing {selected.length}
        {selected.length === 1 ? "key" : "keys"} on the active profile{selected.length >
        1
          ? "; values shown are the first key's"
          : ""}.
      {/if}
    </p>
  </FixedScrollArea>
</div>
