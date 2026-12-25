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
  import type { AdvancedKey } from "$lib/ajazz/advanced"
  import { KeyMode } from "$lib/ajazz/protocol"
  import * as KeyButton from "$lib/components/key-button"
  import { KeyboardEditorKeyboard } from "$lib/components/keyboard-editor"
  import { advancedStateContext } from "../context.svelte"
  import { advancedQueryContext } from "../queries/advanced-query.svelte"

  const query = advancedQueryContext.get()
  const state = advancedStateContext.get()

  const tag = (a: AdvancedKey) => {
    switch (a.type) {
      case "snap":
        return `SNAP ${query.name(a.partner)}`
      case "modTap":
        return "MOD-TAP"
      case "toggle":
        return "TOGGLE"
      case "other":
        return a.mode === KeyMode.DKS ? "DKS" : `MODE ${a.mode}`
    }
  }

  const selected = $derived(
    state.key === null ? undefined : query.keys.current?.[state.key],
  )
  const partner = $derived(selected?.type === "snap" ? selected.partner : null)

  function click(key: number) {
    if (state.slot === "partner" && state.key !== null && key !== state.key) {
      if (query.set(state.key, { type: "snap", partner: key }))
        state.slot = null
      return
    }
    state.select(state.key === key ? null : key)
  }
</script>

<KeyboardEditorKeyboard>
  {#snippet keyGenerator(key)}
    {#if !query.keys.current}
      <KeyButton.Skeleton />
    {:else}
      {@const a = query.keys.current[key]}
      <KeyButton.Root
        aria-label="{query.name(key)}{a ? `, ${tag(a)}` : ''}"
        aria-pressed={state.key === key}
        class={state.key === key
          ? "shadow-[0_0_0_0.09em_var(--signal)]"
          : partner === key
            ? "shadow-[0_0_0_0.07em_var(--release)]"
            : ""}
        onclick={() => click(key)}
      >
        {#if a}
          <div
            class="pointer-events-none absolute inset-[0.12em] rounded-[inherit] bg-signal/20"
          ></div>
        {/if}
        <span class="relative max-w-full truncate font-medium"
          >{query.name(key)}</span
        >
        {#if a}
          <div
            class="relative mt-[0.35em] max-w-[92%] truncate rounded-[0.2em] bg-signal px-[0.35em] py-[0.12em] text-[0.42em] leading-none font-bold tracking-wider text-primary-foreground"
          >
            {tag(a)}
          </div>
        {/if}
      </KeyButton.Root>
    {/if}
  {/snippet}
</KeyboardEditorKeyboard>
