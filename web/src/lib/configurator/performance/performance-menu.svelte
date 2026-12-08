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
  import Switch from "$lib/components/switch.svelte"
  import { mmToUnits } from "$lib/distance"
  import { keyboardContext } from "$lib/keyboard"
  import { performanceStateContext } from "../context.svelte"
  import { travelQueryContext } from "../queries/travel-query.svelte"

  const { keys } = $derived(performanceStateContext.get())
  const limits = keyboardContext.get().metadata.travel

  const travelQuery = travelQueryContext.get()
  const { current: travel } = $derived(travelQuery.travel)

  const selected = $derived([...keys])
  const first = $derived(
    selected.length > 0 && travel ? travel[selected[0]] : undefined,
  )
  const disabled = $derived(first === undefined)
  const rtEnabled = $derived(
    first !== undefined && (first.mode & RAPID_TRIGGER) !== 0,
  )

  const travelMin = mmToUnits(0.1)
  const travelMax = mmToUnits(limits.changeMax)
  const step = mmToUnits(limits.step)
</script>

<div class="grid size-full grid-cols-[minmax(0,1fr)_24rem]">
  <FixedScrollArea class="flex flex-col gap-4 p-4">
    <DistanceSlider
      bind:committed={
        () => first?.actuation ?? 200,
        (v) => travelQuery.set(selected, { actuation: v })
      }
      description={rtEnabled
        ? "Rapid Trigger starts working once the key passes this depth."
        : "How deep the key must go before a press is registered."}
      {disabled}
      max={travelMax}
      min={travelMin}
      {step}
      title="Actuation Point"
    />
    <DistanceSlider
      bind:committed={
        () => first?.release ?? 200,
        (v) => travelQuery.set(selected, { release: v })
      }
      description="Depth at which the key is released again (without Rapid Trigger)."
      {disabled}
      max={travelMax}
      min={travelMin}
      {step}
      title="Release Point"
    />
    <DistanceSlider
      bind:committed={
        () => first?.rtPress ?? 50,
        (v) => travelQuery.set(selected, { rtPress: v })
      }
      description="How far the key must move down again to register a new press."
      disabled={disabled || !rtEnabled}
      max={mmToUnits(limits.rtMax)}
      min={mmToUnits(limits.rtMin)}
      step={1}
      title="Rapid Trigger Press Sensitivity"
    />
    <DistanceSlider
      bind:committed={
        () => first?.rtRelease ?? 50,
        (v) => travelQuery.set(selected, { rtRelease: v })
      }
      description="How far the key must move up to register a release."
      disabled={disabled || !rtEnabled}
      max={mmToUnits(limits.rtMax)}
      min={mmToUnits(limits.rtMin)}
      step={1}
      title="Rapid Trigger Release Sensitivity"
    />
    <DistanceSlider
      bind:committed={
        () => first?.deadZone ?? 30,
        (v) => travelQuery.set(selected, { deadZone: v })
      }
      description="Ignore the last part of the travel near the bottom, so bottoming out cannot cause stray releases."
      {disabled}
      max={mmToUnits(limits.deadZoneMax)}
      min={0}
      step={mmToUnits(limits.deadZoneStep)}
      title="Bottom Dead Zone"
    />
  </FixedScrollArea>
  <FixedScrollArea class="flex flex-col gap-4 p-4">
    <Switch
      bind:checked={
        () => rtEnabled, (v) => travelQuery.setRapidTrigger(selected, v)
      }
      description="Register presses and releases from the direction the key moves instead of fixed depths."
      {disabled}
      id="rapid-trigger"
      title="Enable Rapid Trigger"
    />
    <p class="text-sm text-muted-foreground">
      Settings apply to the selected keys of the active profile. When several
      keys are selected, the sliders show the first one.
    </p>
  </FixedScrollArea>
</div>
