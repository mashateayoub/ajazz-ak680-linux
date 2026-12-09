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

<!-- The board with each cap lit by an approximation of the chosen effect. -->
<script lang="ts">
  import type { Lighting } from "$lib/ajazz/protocol"
  import { KeyButton } from "$lib/components/key-button"
  import { KeyboardEditorKeyboard } from "$lib/components/keyboard-editor"
  import { keyboardContext } from "$lib/keyboard"
  import { displayLayoutContext, globalStateContext } from "../context.svelte"
  import { ledColor, type KeyPos } from "./preview"

  const { lighting }: { lighting: Lighting | undefined } = $props()

  const { metadata } = keyboardContext.get()
  const layout = displayLayoutContext.get()
  const globalState = globalStateContext.get()

  const positions = $derived(
    new Map<number, KeyPos>(
      layout.displayKeys.map(({ key, x, y, w, h }) => [
        key,
        { key, x: x + w / 2, y: y + h / 2 },
      ]),
    ),
  )

  // ~30 fps while the tab is shown
  let t = $state(0)
  $effect(() => {
    if (globalState.tab !== "lighting") return
    let raf = 0
    let last = 0
    const tick = (now: number) => {
      if (now - last > 33) {
        t = now / 1000
        last = now
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  })

  /** --led for the glow; --led-legend only on lit keys (the hue, brightened) */
  const ledStyle = (key: number) => {
    const p = positions.get(key)
    if (!lighting || !p) return "--led: rgb(0 0 0)"
    const [r, g, b] = ledColor(lighting, p, t, layout.width, layout.height)
    const peak = Math.max(r, g, b)
    let style = `--led: rgb(${r | 0} ${g | 0} ${b | 0});`
    if (peak > 40) {
      const lift = (c: number) => ((c / peak) * 255 * 0.7 + 255 * 0.3) | 0
      style += ` --led-legend: rgb(${lift(r)} ${lift(g)} ${lift(b)});`
    }
    return style
  }
</script>

<KeyboardEditorKeyboard>
  {#snippet keyGenerator(key)}
    <KeyButton class="led" style={ledStyle(key)} tabindex={-1}>
      <span>{metadata.keyNames[String(key)] ?? ""}</span>
    </KeyButton>
  {/snippet}
</KeyboardEditorKeyboard>
