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
  import { CircleIcon, PlusIcon, SquareIcon, XIcon } from "@lucide/svelte"
  import {
    decodeMacroKeycode,
    MACRO_MAX_BYTES,
    MACRO_SLOTS,
    macroKeycode,
    MacroPlay,
    macroSize,
    type MacroEvent,
  } from "$lib/ajazz/macros"
  import { unpackKeycode } from "$lib/ajazz/protocol"
  import FixedScrollArea from "$lib/components/fixed-scroll-area.svelte"
  import KeycodeAccordion from "$lib/components/keycode-accordion.svelte"
  import { Button } from "$lib/components/ui/button"
  import { Input } from "$lib/components/ui/input"
  import { Switch } from "$lib/components/ui/switch"
  import { keyboardContext, LAYER_BASE } from "$lib/keyboard"
  import { keycodeMetadata } from "$lib/keycodes"
  import { untrack } from "svelte"
  import { toast } from "svelte-sonner"
  import { globalStateContext, macroStateContext } from "../context.svelte"
  import { keymapQueryContext } from "../queries/keymap-query.svelte"
  import {
    macroDuration,
    MacroRecorder,
    type RecordedKey,
  } from "../queries/macro-changes"
  import { macroQueryContext } from "../queries/macro-query.svelte"
  import MacroSteps from "./macro-steps.svelte"

  const { metadata } = keyboardContext.get()
  const selection = macroStateContext.get()
  const query = macroQueryContext.get()
  const keymapQuery = keymapQueryContext.get()

  const { current: macros } = $derived(query.macros)
  const slot = $derived(selection.slot)
  const current = $derived(slot === null ? null : (macros?.[slot] ?? null))
  const macro = $derived(current === "unknown" ? null : current)

  // ---- keys that play a macro -------------------------------------------------
  const bindings = $derived(
    (keymapQuery.keymap.current ?? []).flatMap((row, layer) =>
      row.flatMap((keycode, key) => {
        const m = decodeMacroKeycode(keycode)
        const name = metadata.keyNames[String(key)] ?? `key ${key}`
        return m
          ? [
              {
                ...m,
                layer,
                key,
                name: layer === LAYER_BASE ? name : `Fn+${name}`,
              },
            ]
          : []
      }),
    ),
  )
  const keysOf = (index: number) => bindings.filter((b) => b.index === index)
  const play = $derived(
    slot === null
      ? MacroPlay.TIMES
      : (keysOf(slot)[0]?.play ?? MacroPlay.TIMES),
  )
  const PLAYS = [
    { play: MacroPlay.TIMES, name: "Play" },
    { play: MacroPlay.HELD, name: "While held" },
    { play: MacroPlay.TOGGLE, name: "Until pressed again" },
  ]
  function setPlay(next: MacroPlay) {
    if (slot === null) return
    const keys = keysOf(slot)
    if (keys.length === 0) {
      toast.info("Click a key on the board first: this is set for the key.")
      return
    }
    keymapQuery.setMany(
      keys.map(({ layer, key }) => ({
        layer,
        key,
        keycode: macroKeycode(slot, next),
      })),
    )
  }

  // ---- the list ----------------------------------------------------------------
  const listed = $derived(
    (macros ?? []).flatMap((m, index) =>
      m !== null || index === slot || keysOf(index).length > 0
        ? [{ index, macro: m }]
        : [],
    ),
  )
  const free = $derived(
    (macros ?? []).findIndex((m, i) => m === null && keysOf(i).length === 0),
  )
  function remove(index: number) {
    if (!query.set(index, null)) return
    const keys = keysOf(index)
    if (keys.length > 0)
      keymapQuery.setMany(
        keys.map(({ layer, key }) => ({
          layer,
          key,
          // the factory Fn bindings aren't known: no function
          keycode: layer === LAYER_BASE ? metadata.defaultMatrix[key] : 0,
        })),
      )
    if (slot === index) selection.slot = null
  }

  // ---- editing -------------------------------------------------------------------
  /** False if it didn't fit or couldn't be staged. */
  function save(events: MacroEvent[], repeat = macro?.repeat || 1): boolean {
    if (slot === null || current === "unknown") return false
    const next = { repeat, events }
    if (macroSize(next) > MACRO_MAX_BYTES) {
      toast.error("The macro is full; the keyboard can't store more steps.")
      return false
    }
    return query.set(slot, events.length > 0 ? next : null)
  }

  const DEFAULT_DELAY = 10
  let fixedDelay = $state(false)
  let delay = $state(DEFAULT_DELAY)
  const clampDelay = (v: unknown) =>
    Math.min(0xffff, Math.max(1, Math.round(Number(v)) || 1))

  function add(keycode: number) {
    const [type, b1, code] = unpackKeycode(keycode)
    const key: RecordedKey | null =
      type === 0 && b1 === 0 && code >= 4
        ? { type: "key", usage: code }
        : type === 1 && code >= 240 && code <= 244
          ? { type: "button", button: code - 240 }
          : null
    if (!key) {
      toast.info("Only keys and mouse buttons can be part of a macro.")
      return
    }
    const pause = clampDelay(delay)
    save([
      ...(macro?.events ?? []),
      { ...key, down: true, delay: pause },
      { ...key, down: false, delay: pause },
    ])
  }

  // ---- recording ----------------------------------------------------------------
  const usages: Record<string, number> = {}
  for (const { keycode, webCodes } of keycodeMetadata) {
    const [type, b1, usage] = unpackKeycode(keycode)
    if (type === 0 && b1 === 0) for (const c of webCodes) usages[c] ??= usage
  }

  let recorder: MacroRecorder | null = $state.raw(null)
  let recorded: MacroEvent[] = $state.raw([])
  const steps = $derived([...(macro?.events ?? []), ...recorded])
  const size = $derived(macroSize({ repeat: 1, events: steps }))

  function start() {
    recorder = new MacroRecorder(fixedDelay ? clampDelay(delay) : null)
    recorded = []
  }
  function stop() {
    if (!recorder) return
    const events = recorder.finish(performance.now())
    recorder = null
    recorded = []
    if (events.length > 0) save([...(macro?.events ?? []), ...events])
  }
  function onKey(ev: KeyboardEvent, down: boolean) {
    if (!recorder) return
    ev.preventDefault()
    ev.stopPropagation()
    const usage = usages[ev.code]
    if (ev.repeat || usage === undefined) return
    if (!recorder.record({ type: "key", usage }, down, ev.timeStamp)) return
    recorded = [...recorder.events]
    // room for releasing the keys that are held
    if (macroSize({ repeat: 1, events: steps }) > MACRO_MAX_BYTES - 32) {
      toast.info("The macro is full: recording stopped.")
      stop()
    }
  }
  // the tab stays in the page when another one is opened
  const globalState = globalStateContext.get()
  $effect(() => {
    if (globalState.tab !== "macros") untrack(stop)
  })
  // another slot: what was recorded belongs to the old one
  $effect(() => {
    void slot
    return () => {
      recorder = null
      recorded = []
    }
  })
</script>

<svelte:window
  onblur={stop}
  onkeydowncapture={(ev) => onKey(ev, true)}
  onkeyupcapture={(ev) => onKey(ev, false)}
/>

{#snippet heading(text: string)}
  <h2
    class="font-display text-xs font-semibold tracking-[0.2em] text-muted-foreground uppercase"
  >
    {text}
  </h2>
{/snippet}

<div
  class="grid size-full grid-cols-[minmax(13rem,1fr)_minmax(0,2fr)_minmax(0,2fr)] divide-x"
>
  <FixedScrollArea class="flex flex-col gap-3 p-4 text-sm">
    {@render heading("Macros")}
    {#if query.macros.error}
      <p class="text-destructive">Could not read the macros.</p>
      <div>
        <Button
          onclick={() => query.staged.refresh()}
          size="sm"
          variant="outline">Try again</Button
        >
      </div>
    {:else if !macros}
      <p class="text-muted-foreground" role="status">
        Reading slot {query.progress} of {MACRO_SLOTS}…
      </p>
    {:else}
      <ul class="grid gap-1.5 empty:hidden">
        {#each listed as m (m.index)}
          <li
            class="flex items-center gap-1 rounded-lg border {m.index === slot
              ? 'border-signal/60 bg-signal/10'
              : 'bg-card/60'}"
          >
            <button
              class="grid min-w-0 flex-1 px-3 py-2 text-left"
              onclick={() =>
                (selection.slot = m.index === slot ? null : m.index)}
            >
              <span class="font-medium">Macro {m.index + 1}</span>
              <span class="text-xs text-muted-foreground">
                {#if m.macro === null}
                  empty
                {:else if m.macro === "unknown"}
                  made in another app
                {:else}
                  {m.macro.events.length} steps, {macroDuration(m.macro)} ms
                {/if}
                {#if keysOf(m.index).length > 0}
                  · on {keysOf(m.index)
                    .map((k) => k.name)
                    .join(", ")}
                {/if}
              </span>
            </button>
            {#if m.macro !== null}
              <Button
                aria-label="Delete macro {m.index + 1}"
                class="mr-1"
                onclick={() => remove(m.index)}
                size="icon-sm"
                title="Delete. Keys on other profiles that play it will do nothing."
                variant="ghost"><XIcon /></Button
              >
            {/if}
          </li>
        {/each}
      </ul>
      <div>
        <Button
          disabled={free === -1}
          onclick={() => (selection.slot = free)}
          size="sm"
          variant="outline"><PlusIcon /> New macro</Button
        >
      </div>
      <p class="text-xs text-muted-foreground">
        The {MACRO_SLOTS} macro slots are shared by all profiles.
      </p>
    {/if}
  </FixedScrollArea>

  <FixedScrollArea class="flex flex-col gap-4 p-4 text-sm">
    {#if slot === null || !macros}
      {@render heading("Steps")}
      <p class="text-muted-foreground">
        Choose a macro on the left or make a new one.
      </p>
    {:else}
      <div class="flex items-center justify-between gap-4">
        <span class="text-2xl font-semibold">Macro {slot + 1}</span>
        {#if recorder}
          <Button onclick={stop} size="sm" variant="destructive"
            ><SquareIcon class="animate-pulse fill-current" /> Stop</Button
          >
        {:else}
          <Button
            disabled={current === "unknown"}
            onclick={start}
            size="sm"
            variant="outline"
            ><CircleIcon class="fill-destructive text-destructive" /> Record</Button
          >
        {/if}
      </div>
      {#if current === "unknown"}
        <p class="text-muted-foreground">
          This macro was made in another app and has steps this app doesn't
          know. It can be bound to keys or deleted, but not edited.
        </p>
      {:else}
        <label class="flex items-center gap-3">
          <Switch bind:checked={fixedDelay} disabled={!!recorder} size="sm" />
          <span class="text-xs text-muted-foreground"
            >Record with the same pause after every step</span
          >
          <Input
            aria-label="Pause in ms"
            class="ml-auto h-7 w-20 text-right"
            disabled={!!recorder}
            max={0xffff}
            min={1}
            onchange={() => (delay = clampDelay(delay))}
            type="number"
            bind:value={delay}
          />
          <span class="text-xs text-muted-foreground">ms</span>
        </label>
      {/if}
      {#if current !== null}
        <div
          class="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="How it is played"
        >
          {#each PLAYS as p (p.play)}
            <Button
              aria-pressed={play === p.play}
              class={play === p.play ? "border-signal/60! bg-signal/15!" : ""}
              onclick={() => setPlay(p.play)}
              size="sm"
              variant="outline">{p.name}</Button
            >
          {/each}
          {#if play === MacroPlay.TIMES && macro}
            <Input
              aria-label="Times"
              class="h-8 w-16 text-right"
              max={0xffff}
              min={1}
              onchange={(ev) => {
                const n = clampDelay(ev.currentTarget.value)
                ev.currentTarget.value = String(n)
                save(macro.events, n)
              }}
              type="number"
              value={macro.repeat || 1}
            />
            <span class="text-xs text-muted-foreground">times</span>
          {/if}
        </div>
      {/if}
      {#if steps.length > 0}
        <MacroSteps
          disabled={!!recorder}
          events={steps}
          onChange={(events) => save(events)}
        />
        <p class="readout text-xs text-muted-foreground">
          {size} of {MACRO_MAX_BYTES} bytes
        </p>
      {:else if recorder}
        <p class="text-muted-foreground">Type the macro now.</p>
      {:else if current === null}
        <p class="text-muted-foreground">
          Press Record and type, or add keys from the list on the right.
        </p>
      {/if}
    {/if}
  </FixedScrollArea>

  <FixedScrollArea class="flex flex-col gap-3 p-4 text-sm">
    {@render heading("Add a key")}
    {#if slot !== null && macros && current !== "unknown" && !recorder}
      <KeycodeAccordion onKeycodeSelected={add} />
    {:else}
      <p class="text-muted-foreground">
        Keys and mouse buttons are added here to the end of the chosen macro.
      </p>
    {/if}
  </FixedScrollArea>
</div>
