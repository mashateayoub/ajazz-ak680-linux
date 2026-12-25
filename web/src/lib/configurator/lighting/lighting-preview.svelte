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
  import type { Lighting, Picture } from "$lib/ajazz/protocol"
  import { KeyButton } from "$lib/components/key-button"
  import { KeyboardEditorKeyboard } from "$lib/components/keyboard-editor"
  import { keyboardContext } from "$lib/keyboard"
  import { displayLayoutContext, globalStateContext } from "../context.svelte"
  import { ledColor, type KeyPos } from "./preview"

  const {
    lighting,
    picture,
    onPaint,
  }: {
    lighting: Lighting | undefined
    /** colours of the custom picture that is shown */
    picture?: Picture
    /** set while keys can be painted */
    onPaint?: (key: number) => void
  } = $props()

  // the button is held: every key the pointer passes is painted
  let painting = false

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
    // a picture doesn't move
    if (globalState.tab !== "lighting" || onPaint) return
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
    const [r, g, b] = ledColor(
      lighting,
      p,
      t,
      layout.width,
      layout.height,
      picture,
    )
    const peak = Math.max(r, g, b)
    let style = `--led: rgb(${r | 0} ${g | 0} ${b | 0});`
    if (peak > 40) {
      const lift = (c: number) => ((c / peak) * 255 * 0.7 + 255 * 0.3) | 0
      style += ` --led-legend: rgb(${lift(r)} ${lift(g)} ${lift(b)});`
    }
    return style
  }
</script>

<svelte:window
  onblur={() => (painting = false)}
  onpointercancel={() => (painting = false)}
  onpointerup={() => (painting = false)}
/>

<KeyboardEditorKeyboard>
  {#snippet keyGenerator(key)}
    <KeyButton
      aria-label={onPaint
        ? `Colour ${metadata.keyNames[String(key)]}`
        : undefined}
      class={onPaint ? "led cursor-crosshair! touch-none" : "led"}
      onclick={() => onPaint?.(key)}
      onpointerdown={(ev) => {
        if (!onPaint || ev.button !== 0) return
        // a touch would keep all events on the first key
        ev.currentTarget.releasePointerCapture(ev.pointerId)
        painting = true
        onPaint(key)
      }}
      onpointerenter={() => painting && onPaint?.(key)}
      style={ledStyle(key)}
      tabindex={onPaint ? 0 : -1}
    >
      <span>{metadata.keyNames[String(key)] ?? ""}</span>
    </KeyButton>
  {/snippet}
</KeyboardEditorKeyboard>
