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
  import { RAPID_TRIGGER, switchName } from "$lib/ajazz/protocol"
  import FixedScrollArea from "$lib/components/fixed-scroll-area.svelte"
  import { Button } from "$lib/components/ui/button"
  import { Switch } from "$lib/components/ui/switch"
  import { displayTravel, mmToUnits } from "$lib/distance"
  import { keyboardContext } from "$lib/keyboard"
  import { resource } from "runed"
  import { FULL_TRAVEL_SHARE } from "../calibration/state.svelte"
  import { displayLayoutContext } from "../context.svelte"
  import { keyList } from "../queries/changes"
  import { liveTravelQueryContext } from "../queries/live-travel-query.svelte"
  import { travelQueryContext } from "../queries/travel-query.svelte"
  import { CHATTER_MS, keyTesterContext } from "./state.svelte"

  const keyboard = keyboardContext.get()
  const { metadata } = keyboard
  const tester = keyTesterContext.get()
  const liveQuery = liveTravelQueryContext.get()
  const travelQuery = travelQueryContext.get()
  const travel = $derived(travelQuery.applied)
  const full = mmToUnits(metadata.travel.max)

  const allKeys = $derived(
    displayLayoutContext.get().displayKeys.map(({ key }) => key),
  )
  const name = (key: number) => metadata.keyNames[String(key)] ?? `key ${key}`

  const isFull = (k: number) =>
    (tester.deepest.get(k) ?? 0) >= full * FULL_TRAVEL_SHARE
  const complete = $derived(allKeys.filter(isFull))
  const partly = $derived(
    allKeys.filter((k) => tester.deepest.has(k) && !isFull(k)),
  )
  const chattering = $derived(allKeys.filter((k) => tester.chatter.has(k)))

  const switches = resource(
    () => {},
    () => keyboard.getSwitchTypes(),
  )
  /** [type name, keys], most common first */
  const switchGroups = $derived.by(() => {
    const types = switches.current
    if (!types) return []
    const groups: Record<string, number[]> = {}
    for (const k of allKeys) (groups[switchName(types[k])] ??= []).push(k)
    return Object.entries(groups).sort(([, a], [, b]) => b.length - a.length)
  })
</script>

{#snippet heading(text: string)}
  <h2
    class="font-display text-xs font-semibold tracking-[0.2em] text-muted-foreground uppercase"
  >
    {text}
  </h2>
{/snippet}

<div class="grid size-full grid-cols-3 divide-x">
  <FixedScrollArea class="flex flex-col gap-3 p-4 text-sm">
    {@render heading("Progress")}
    <div class="flex items-baseline gap-2">
      <span class="readout text-4xl font-semibold text-signal"
        >{complete.length}</span
      >
      <span class="text-muted-foreground"
        >of {allKeys.length} keys reached full travel</span
      >
    </div>
    <div class="h-1.5 overflow-hidden rounded-full bg-muted">
      <div
        class="h-full rounded-full bg-signal transition-[width]"
        style:width="{(100 * complete.length) / allKeys.length}%"
      ></div>
    </div>
    {#if partly.length > 0}
      <p class="text-muted-foreground">
        Not all the way down yet: {keyList(partly, name)}
      </p>
    {/if}
    {#if chattering.length > 0}
      <p class="text-destructive">
        Chatter on {keyList(chattering, name)}: pressed again within {CHATTER_MS}
        ms of the release. Calibrate, or raise the Rapid Trigger sensitivity distances.
      </p>
    {/if}
    {#if liveQuery.error}
      <p class="text-destructive">{liveQuery.error}</p>
    {:else if !keyboard.pushesEvents}
      <p class="text-muted-foreground">
        The browser may only use part of the keyboard, so readings are slow:
        quick presses and chatter can be missed. Disconnect, then use “Choose
        another device” once and pick the keyboard again.
      </p>
    {/if}
  </FixedScrollArea>

  <FixedScrollArea class="flex flex-col gap-3 p-4 text-sm">
    {@render heading("Key")}
    {#if tester.key === null}
      <p class="text-muted-foreground">Press or click a key.</p>
    {:else}
      {@const key = tester.key}
      {@const t = travel?.[key]}
      <span class="text-2xl font-semibold">{name(key)}</span>
      <dl class="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5">
        <dt class="text-muted-foreground">Now</dt>
        <dd class="readout">
          {displayTravel(liveQuery.current?.[key] ?? 0)} mm
        </dd>
        <dt class="text-muted-foreground">Deepest</dt>
        <dd class="readout">
          {displayTravel(tester.deepest.get(key) ?? 0)} mm
        </dd>
        <dt class="text-muted-foreground">Presses</dt>
        <dd class="readout">{tester.presses.get(key) ?? 0}</dd>
        <dt class="text-muted-foreground">Chatter</dt>
        <dd class="readout">{tester.chatter.get(key) ?? 0}</dd>
        {#if t}
          <dt class="text-muted-foreground">Presses at</dt>
          <dd class="readout">
            {displayTravel(t.actuation)} mm{t.mode & RAPID_TRIGGER
              ? ", Rapid Trigger"
              : ""}
          </dd>
        {/if}
        {#if switches.current}
          <dt class="text-muted-foreground">Switch</dt>
          <dd>{switchName(switches.current[key])}</dd>
        {/if}
      </dl>
    {/if}
  </FixedScrollArea>

  <FixedScrollArea class="flex flex-col gap-3 p-4 text-sm">
    {@render heading("Switches")}
    {#if switches.error}
      <p class="text-destructive">Could not read the switch types.</p>
      <div>
        <Button onclick={() => switches.refetch()} size="sm" variant="outline"
          >Try again</Button
        >
      </div>
    {:else}
      <ul class="grid gap-1.5">
        {#each switchGroups as [type, keys] (type)}
          <li class="flex items-baseline justify-between gap-4">
            <span>{type}</span>
            <span class="text-right text-muted-foreground">
              {keys.length === allKeys.length
                ? "all keys"
                : keys.length > 12
                  ? `${keys.length} keys`
                  : keyList(keys, name)}
            </span>
          </li>
        {/each}
      </ul>
    {/if}
    <p class="text-xs text-muted-foreground">
      The switch type is a setting stored on the keyboard, not a measurement.
      Change it in the official app after swapping switches.
    </p>
    <label class="mt-2 flex cursor-pointer items-center gap-3">
      <Switch bind:checked={tester.capture} size="sm" />
      <span class="text-xs text-muted-foreground">
        Keep typed keys from scrolling or clicking on this page (Shift+Tab still
        moves the focus).
      </span>
    </label>
  </FixedScrollArea>
</div>
