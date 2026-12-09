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

<!-- A titled instrument panel: hairline border, display-font caption. -->
<script lang="ts">
  import { cn } from "$lib/utils"
  import type { Snippet } from "svelte"

  const {
    title,
    tone,
    class: className,
    children,
  }: {
    title: string
    tone?: "danger"
    class?: string
    children: Snippet
  } = $props()
</script>

<section
  class={cn(
    "flex flex-col gap-5 rounded-lg border bg-card/70 p-4 shadow-[inset_0_1px_0_oklch(1_0_0/4%)]",
    tone === "danger" && "border-destructive/30 bg-destructive/5",
    className,
  )}
>
  <h2
    class={cn(
      "-mb-1 font-display text-xs font-semibold tracking-[0.2em] text-muted-foreground uppercase",
      tone === "danger" && "text-destructive",
    )}
  >
    {title}
  </h2>
  {@render children()}
</section>
