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
    decodeMacroKeycode,
    macroKeycode,
    MacroPlay,
  } from "$lib/ajazz/macros"
  import * as KeyButton from "$lib/components/key-button"
  import { KeyboardEditorKeyboard } from "$lib/components/keyboard-editor"
  import { keyboardContext, LAYER_BASE } from "$lib/keyboard"
  import { toast } from "svelte-sonner"
  import { macroStateContext } from "../context.svelte"
  import { keymapQueryContext } from "../queries/keymap-query.svelte"
  import { macroQueryContext } from "../queries/macro-query.svelte"

  const { metadata } = keyboardContext.get()
  const state = macroStateContext.get()
  const macroQuery = macroQueryContext.get()
  const keymapQuery = keymapQueryContext.get()
  const base = $derived(keymapQuery.keymap.current?.[LAYER_BASE])

  const name = (key: number) => metadata.keyNames[String(key)] ?? `key ${key}`

  function click(key: number) {
    const bound = decodeMacroKeycode(base?.[key] ?? 0)
    const { slot } = state
    if (slot === null) {
      if (bound) state.slot = bound.index
      return
    }
    if (bound?.index === slot) {
      keymapQuery.set({
        layer: LAYER_BASE,
        key,
        keycode: metadata.defaultMatrix[key],
      })
      return
    }
    if (!macroQuery.macros.current?.[slot]) {
      toast.info("Record or add the steps of this macro first.")
      return
    }
    // like the keys that already play it
    const play =
      (base ?? []).map(decodeMacroKeycode).find((m) => m?.index === slot)
        ?.play ?? MacroPlay.TIMES
    keymapQuery.set({
      layer: LAYER_BASE,
      key,
      keycode: macroKeycode(slot, play),
    })
  }
</script>

<KeyboardEditorKeyboard>
  {#snippet keyGenerator(key)}
    {#if !base}
      <KeyButton.Skeleton />
    {:else}
      {@const macro = decodeMacroKeycode(base[key])}
      {@const selected = macro !== null && macro.index === state.slot}
      <KeyButton.Root
        aria-label="{name(key)}{macro
          ? `, plays macro ${macro.index + 1}`
          : ''}"
        aria-pressed={selected}
        class={selected ? "shadow-[0_0_0_0.09em_var(--signal)]" : ""}
        onclick={() => click(key)}
      >
        {#if macro}
          <div
            class="pointer-events-none absolute inset-[0.12em] rounded-[inherit] {selected
              ? 'bg-signal/25'
              : 'bg-release/20'}"
          ></div>
        {/if}
        <span class="relative max-w-full truncate font-medium">{name(key)}</span
        >
        {#if macro}
          <div
            class="relative mt-[0.35em] rounded-[0.2em] px-[0.35em] py-[0.12em] text-[0.42em] leading-none font-bold tracking-wider text-primary-foreground {selected
              ? 'bg-signal'
              : 'bg-release'}"
          >
            MACRO {macro.index + 1}
          </div>
        {/if}
      </KeyButton.Root>
    {/if}
  {/snippet}
</KeyboardEditorKeyboard>
