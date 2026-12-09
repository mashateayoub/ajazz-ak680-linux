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
  import * as KeyboardEditor from "$lib/components/keyboard-editor"
  import LayerSelect from "$lib/components/layer-select.svelte"
  import { Button } from "$lib/components/ui/button"
  import { keyboardContext, LAYER_BASE } from "$lib/keyboard"
  import { remapStateContext } from "../context.svelte"
  import { keymapQueryContext } from "../queries/keymap-query.svelte"

  const remapState = remapStateContext.get()
  const { layer } = $derived(remapState)
  const { defaultMatrix } = keyboardContext.get().metadata

  const keymapQuery = keymapQueryContext.get()
  const { current: keymap } = $derived(keymapQuery.keymap)
  let resetting = $state(false)

  /** Write back the factory binding of every key that differs from it. */
  async function resetBaseLayer() {
    if (!keymap) return
    resetting = true
    try {
      const base = keymap[LAYER_BASE]
      await keymapQuery.setMany(
        defaultMatrix
          .map((keycode, key) => ({ layer: LAYER_BASE, key, keycode }))
          .filter(({ key, keycode }) => base[key] !== keycode),
      )
    } finally {
      resetting = false
    }
  }
</script>

<KeyboardEditor.Menubar>
  <LayerSelect bind:layer={() => layer, (v) => remapState.setLayer(v)} />
  <div class="flex items-center gap-2">
    <Button
      disabled={layer !== LAYER_BASE || !keymap || resetting}
      onclick={resetBaseLayer}
      size="sm"
      title={layer === LAYER_BASE
        ? ""
        : "Factory Fn bindings are not known to this app"}
      variant="destructive"
    >
      {resetting ? "Resetting…" : "Reset Base Layer"}
    </Button>
    <KeyboardEditor.LayoutDialog />
  </div>
</KeyboardEditor.Menubar>
