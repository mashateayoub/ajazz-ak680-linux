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
  import { cn, type WithElementRef } from "$lib/utils"
  import type { Snippet } from "svelte"
  import type { HTMLButtonAttributes } from "svelte/elements"
  import { tv, type VariantProps } from "tailwind-variants"

  // .keycap (app.css) draws the cap; --press sinks and lights it (0..1)
  const keyButtonVariants = tv({
    base: "keycap gap-0 p-0 text-[length:inherit] [&_svg:not([class*='size-'])]:size-[1em]",
    variants: {
      size: {
        default: "[&_span]:text-[length:0.875em]",
        sm: "[&_span]:text-[length:0.75em]",
      },
    },
    defaultVariants: { size: "default" },
  })

  let {
    children,
    class: className,
    ref = $bindable(null),
    size = "default",
    child,
    press = 0,
    style,
    ...props
  }: WithElementRef<HTMLButtonAttributes> &
    VariantProps<typeof keyButtonVariants> & {
      child?: Snippet<[{ props: Record<string, unknown> }]>
      /** live key depth, 0 (rest) .. 1 (bottomed out) */
      press?: number
    } = $props()

  const mergedProps = $derived({
    children,
    class: cn(keyButtonVariants({ size }), className),
    style: `--press: ${Math.max(0, Math.min(1, press)).toFixed(3)};${style ?? ""}`,
    ...props,
  })
</script>

{#if child}
  {@render child({ props: mergedProps })}
{:else}
  <button bind:this={ref} {...mergedProps}>
    {@render children?.()}
  </button>
{/if}
