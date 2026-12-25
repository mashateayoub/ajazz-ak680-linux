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
    DKS_BINDINGS,
    DKS_START,
    DksAction,
    MOD_TAP_TIME,
    type AdvancedKey,
    type DksBinding,
  } from "$lib/ajazz/advanced"
  import { Keycode } from "$lib/ajazz/keycodes"
  import { KC_NONE } from "$lib/ajazz/protocol"
  import CommitSlider from "$lib/components/commit-slider.svelte"
  import DistanceSlider from "$lib/components/distance-slider.svelte"
  import FixedScrollArea from "$lib/components/fixed-scroll-area.svelte"
  import KeycodeAccordion from "$lib/components/keycode-accordion.svelte"
  import { KeycodeButton } from "$lib/components/keycode-button"
  import { Button } from "$lib/components/ui/button"
  import { getKeycodeMetadata } from "$lib/keycodes"
  import { unitToStyle } from "$lib/ui"
  import { advancedStateContext, type AdvancedSlot } from "../context.svelte"
  import { describeAdvancedKey, snapPartner } from "../queries/advanced-changes"
  import { advancedQueryContext } from "../queries/advanced-query.svelte"
  import DksEditor from "./dks-editor.svelte"

  const query = advancedQueryContext.get()
  const state = advancedStateContext.get()
  const { current: all } = $derived(query.keys)

  const key = $derived(state.key)
  const current = $derived(key === null ? null : (all?.[key] ?? null))

  type Type = "normal" | "snap" | "modTap" | "toggle" | "dks"
  const TYPES: { type: Type; name: string; text: string }[] = [
    { type: "normal", name: "Normal", text: "Types what Remap says." },
    {
      type: "snap",
      name: "Snap Tap",
      text: "Two keys, such as A and D: the one pressed last wins.",
    },
    {
      type: "modTap",
      name: "Mod-Tap",
      text: "One key when tapped, another when held.",
    },
    {
      type: "toggle",
      name: "Toggle",
      text: "Press to start, press again to stop.",
    },
    {
      type: "dks",
      name: "Dynamic Keystroke",
      text: "Up to four keys in one stroke, on the way down and up.",
    },
  ]
  /** Snap Tap is chosen but its other key isn't yet */
  const shownType = $derived(
    state.slot === "partner" ? "snap" : (current?.type ?? "normal"),
  )

  function choose(type: Type) {
    if (key === null || type === shownType) return
    switch (type) {
      case "normal":
        if (current === null || query.set(key, null)) state.slot = null
        return
      case "snap":
        state.slot = "partner"
        return
      case "modTap":
        if (
          query.set(key, {
            type,
            tap: ownKeycode(key),
            hold: Keycode.KC_LEFT_SHIFT,
            time: MOD_TAP_TIME.default,
          })
        )
          state.slot = "hold"
        return
      case "toggle":
        if (query.set(key, { type, keycode: ownKeycode(key), repeat: false }))
          state.slot = "keycode"
        return
      case "dks": {
        // starts out as a normal key: held while it is below the start depth
        const own: DksBinding = {
          keycode: ownKeycode(key),
          stages: [DksAction.HOLD_ON, DksAction.HOLD_ON, DksAction.HOLD, 0],
        }
        const empty = (): DksBinding => ({
          keycode: KC_NONE,
          stages: [0, 0, 0, 0],
        })
        const bindings = [own]
        while (bindings.length < DKS_BINDINGS) bindings.push(empty())
        if (query.set(key, { type, start: DKS_START.default, bindings }))
          state.slot = 1
      }
    }
  }

  /** Changing the mode keeps the key's own letter. */
  function ownKeycode(k: number) {
    if (current?.type === "modTap") return current.tap
    if (current?.type === "toggle") return current.keycode
    if (current?.type === "dks" && current.bindings[0].keycode !== KC_NONE)
      return current.bindings[0].keycode
    return query.binding(k)
  }

  const edit = (next: AdvancedKey) => key !== null && query.set(key, next)

  function pick(keycode: number) {
    if (current?.type === "modTap") {
      if (state.slot === "tap") edit({ ...current, tap: keycode })
      if (state.slot === "hold") edit({ ...current, hold: keycode })
    } else if (current?.type === "toggle" && state.slot === "keycode")
      edit({ ...current, keycode })
    else if (current?.type === "dks" && typeof state.slot === "number") {
      const { slot } = state
      edit({
        ...current,
        bindings: current.bindings.map((b, i) =>
          i !== slot
            ? b
            : {
                keycode,
                // a new key does something right away: a tap at the start
                stages: b.stages.some((s) => s !== DksAction.NONE)
                  ? b.stages
                  : [DksAction.TAP, 0, 0, 0],
              },
        ),
      })
    }
  }

  /** Every binding once: a Snap Tap pair is one entry. */
  const bindings = $derived(
    (all ?? []).flatMap((a, k) => {
      if (!a) return []
      const partner = snapPartner(all ?? [], k)
      if (partner !== null && partner < k) return []
      return [
        {
          key: k,
          title:
            partner !== null
              ? `${query.name(k)} + ${query.name(partner)}`
              : query.name(k),
          text: partner !== null ? "Snap Tap" : summary(a),
        },
      ]
    }),
  )
  const summary = (a: AdvancedKey) =>
    a.type === "dks"
      ? `Dynamic Keystroke: ${a.bindings
          .filter((b) => b.keycode !== KC_NONE)
          .map((b) => getKeycodeMetadata(b.keycode).name)
          .join(", ")}`
      : describe(a)
  const describe = (a: AdvancedKey) =>
    describeAdvancedKey(
      a,
      (k) => query.name(k),
      (c) => getKeycodeMetadata(c).name,
    )
</script>

{#snippet heading(text: string)}
  <h2
    class="font-display text-xs font-semibold tracking-[0.2em] text-muted-foreground uppercase"
  >
    {text}
  </h2>
{/snippet}

{#snippet slot(id: AdvancedSlot, label: string, keycode: number)}
  {@const active = state.slot === id}
  {@const toggle = () => (state.slot = active ? null : id)}
  <div
    class="flex items-center gap-3 rounded-lg border p-2 pr-4 transition-colors {active
      ? 'border-signal/60 bg-signal/10'
      : 'bg-card/60 hover:border-signal/40'}"
  >
    <span class="text-sm" style={unitToStyle()}>
      <KeycodeButton {keycode} onclick={toggle} tabindex={-1} />
    </span>
    <button aria-pressed={active} class="grid text-left" onclick={toggle}>
      <span class="text-sm font-medium">{label}</span>
      <span class="text-xs text-muted-foreground">
        {active ? "Pick a key on the right" : "Change"}
      </span>
    </button>
  </div>
{/snippet}

<div
  class="grid size-full grid-cols-[minmax(12rem,1fr)_minmax(0,2fr)_minmax(0,2fr)] divide-x"
>
  <FixedScrollArea class="flex flex-col gap-3 p-4 text-sm">
    {@render heading("On this profile")}
    {#if query.keys.error}
      <p class="text-destructive">Could not read the advanced keys.</p>
      <div>
        <Button
          onclick={() => query.staged.refresh()}
          size="sm"
          variant="outline">Try again</Button
        >
      </div>
    {:else if !all}
      <p class="text-muted-foreground">Reading…</p>
    {:else if bindings.length === 0}
      <p class="text-muted-foreground">
        No advanced keys yet. Click a key on the board to make one.
      </p>
    {/if}
    <ul class="grid gap-1.5">
      {#each bindings as b (b.key)}
        <li
          class="flex items-center gap-1 rounded-lg border {b.key === key
            ? 'border-signal/60 bg-signal/10'
            : 'bg-card/60'}"
        >
          <button
            class="grid min-w-0 flex-1 px-3 py-2 text-left"
            onclick={() => state.select(b.key)}
          >
            <span class="font-medium">{b.title}</span>
            <span class="text-xs text-muted-foreground">{b.text}</span>
          </button>
          <Button
            aria-label="Make {b.title} normal again"
            class="mr-1"
            onclick={() => query.set(b.key, null)}
            size="sm"
            variant="ghost">Remove</Button
          >
        </li>
      {/each}
    </ul>
  </FixedScrollArea>

  <FixedScrollArea class="flex flex-col gap-4 p-4 text-sm">
    {#if key === null}
      {@render heading("Function")}
      <p class="text-muted-foreground">Click a key on the board.</p>
    {:else}
      <div class="flex items-baseline justify-between gap-4">
        <span class="text-2xl font-semibold">{query.name(key)}</span>
        {#if current}
          <span class="text-right text-xs text-muted-foreground"
            >{summary(current)}</span
          >
        {/if}
      </div>
      <div
        class={current ? "flex flex-wrap gap-1.5" : "grid grid-cols-2 gap-2"}
        role="group"
        aria-label="Function"
      >
        {#each TYPES as t (t.type)}
          <button
            aria-pressed={shownType === t.type}
            title={t.text}
            class="grid content-start gap-0.5 rounded-lg border {current
              ? 'px-2.5 py-1.5'
              : 'p-3'} text-left transition-colors {shownType === t.type
              ? 'border-signal/60 bg-signal/10'
              : 'bg-card/60 hover:border-signal/40'}"
            onclick={() => choose(t.type)}
          >
            <span
              class="font-display text-xs font-semibold tracking-[0.12em] uppercase"
              >{t.name}</span
            >
            {#if !current}<span class="text-xs text-muted-foreground"
                >{t.text}</span
              >{/if}
          </button>
        {/each}
      </div>

      {#if state.slot === "partner"}
        <div
          class="flex items-center justify-between gap-3 rounded-lg border border-release/50 bg-release/10 p-3"
        >
          <span>Click the key on the board to pair with {query.name(key)}.</span
          >
          <Button
            onclick={() => (state.slot = null)}
            size="sm"
            variant="outline">Cancel</Button
          >
        </div>
      {:else if current?.type === "snap"}
        <div class="flex items-center justify-between gap-3">
          <span>
            While both are held, only the one of
            <b>{query.name(key)}</b> and <b>{query.name(current.partner)}</b>
            pressed last counts.
          </span>
          <Button
            onclick={() => (state.slot = "partner")}
            size="sm"
            variant="outline">Other key…</Button
          >
        </div>
      {:else if current?.type === "modTap"}
        <div class="flex flex-wrap gap-2">
          {@render slot("tap", "When tapped", current.tap)}
          {@render slot("hold", "When held", current.hold)}
        </div>
        <CommitSlider
          accent="var(--signal)"
          bind:committed={
            () => current.time, (time) => edit({ ...current, time })
          }
          description="Held longer than this, the key counts as held."
          display={(v) => `${v} ms`}
          max={MOD_TAP_TIME.max}
          min={MOD_TAP_TIME.min}
          step={MOD_TAP_TIME.step}
          title="Hold time"
        />
      {:else if current?.type === "toggle"}
        <div>{@render slot("keycode", "Key", current.keycode)}</div>
        <div class="flex gap-2" role="group" aria-label="While it is on">
          {#each [{ repeat: false, name: "Hold it down" }, { repeat: true, name: "Type it repeatedly" }] as o (o.name)}
            <Button
              aria-pressed={current.repeat === o.repeat}
              class={current.repeat === o.repeat
                ? "border-signal/60 bg-signal/10"
                : ""}
              onclick={() => edit({ ...current, repeat: o.repeat })}
              size="sm"
              variant="outline">{o.name}</Button
            >
          {/each}
        </div>
      {:else if current?.type === "dks"}
        <DksEditor
          bindings={current.bindings}
          bind:slot={state.slot}
          onChange={(bindings) => edit({ ...current, bindings })}
        />
        <DistanceSlider
          accent="var(--signal)"
          bind:committed={
            () => current.start, (start) => edit({ ...current, start })
          }
          description="Depth of the first stage, and of the last on the way up."
          max={DKS_START.max}
          min={DKS_START.min}
          step={DKS_START.step}
          title="Start depth"
        />
      {:else if current?.type === "other"}
        <p class="text-muted-foreground">
          This function was set in the official app and can only be edited
          there. Choosing another one here replaces it.
        </p>
      {/if}
    {/if}
  </FixedScrollArea>

  <FixedScrollArea class="flex flex-col gap-3 p-4 text-sm">
    {@render heading("Keys")}
    {#if state.slot !== null && state.slot !== "partner"}
      <KeycodeAccordion onKeycodeSelected={pick} />
    {:else}
      <p class="text-muted-foreground">
        For a Mod-Tap, Toggle or Dynamic Keystroke key, choose here what it
        types.
      </p>
    {/if}
  </FixedScrollArea>
</div>
