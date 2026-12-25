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
  import type { Rgb } from "$lib/ajazz/protocol"

  const {
    value,
    label = "Colour",
    swatches = [
      [255, 0, 0],
      [255, 96, 0],
      [255, 208, 0],
      [0, 255, 64],
      [0, 255, 208],
      [0, 96, 255],
      [160, 0, 255],
      [255, 0, 160],
      [255, 255, 255],
    ],
    onChange,
  }: {
    value: Rgb
    label?: string
    swatches?: Rgb[]
    onChange: (color: Rgb) => void
  } = $props()

  const toHex = (rgb: number[]) =>
    "#" + rgb.map((c) => c.toString(16).padStart(2, "0")).join("")
  const fromHex = (hex: string): Rgb => [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ]
</script>

<div class="flex flex-col gap-2">
  <span class="font-display text-xs font-semibold tracking-[0.12em] uppercase">
    {label}
  </span>
  <div class="flex flex-wrap items-center gap-2">
    {#each swatches as sw (sw.join())}
      {@const on = sw.every((c, i) => c === value[i])}
      <button
        aria-label={sw.every((c) => c === 0) ? "off" : `colour ${toHex(sw)}`}
        aria-pressed={on}
        class="size-7 rounded-md border border-white/10 transition-transform hover:scale-110 {on
          ? 'outline-2 outline-offset-2 outline-foreground'
          : ''}"
        onclick={() => onChange(sw)}
        style:background={toHex(sw)}
        style:box-shadow="0 0 12px -3px {toHex(sw)}"
      ></button>
    {/each}
    <label
      class="relative size-7 cursor-pointer overflow-hidden rounded-md border bg-[conic-gradient(red,yellow,lime,cyan,blue,magenta,red)]"
      title="Custom colour"
    >
      <input
        class="absolute inset-0 cursor-pointer opacity-0"
        oninput={(e) => onChange(fromHex(e.currentTarget.value))}
        type="color"
        value={toHex(value)}
      />
    </label>
    <span class="ml-1 readout text-xs text-muted-foreground">
      {toHex(value).toUpperCase()}
    </span>
  </div>
</div>
