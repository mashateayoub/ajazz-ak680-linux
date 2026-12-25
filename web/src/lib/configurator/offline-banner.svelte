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

<script lang="ts" module>
  import { Context } from "runed"

  /** Set by the page when it can switch the session to the USB cable. */
  export const useCableContext = new Context<() => void>("ajazz-use-cable")
</script>

<script lang="ts">
  import { CableIcon, MoonIcon } from "@lucide/svelte"
  import { Button } from "$lib/components/ui/button"
  import { keyboardContext } from "$lib/keyboard"

  const keyboard = keyboardContext.get()
  const useCable = useCableContext.getOr(undefined)
</script>

{#if !keyboard.online}
  <div
    class="flex items-center gap-3 border-b border-release/40 bg-release/10 px-4 py-2 text-sm"
    role="status"
  >
    <MoonIcon class="size-4 shrink-0 text-release" />
    <span>
      <span class="font-medium">Keyboard not reachable.</span>
      <span class="text-muted-foreground">
        It is asleep, switched off, out of range or on the USB cable. Press a
        key to wake it; unapplied changes stay pending.
      </span>
    </span>
    {#if useCable && keyboard.wireless}
      <Button
        class="ml-auto h-7 shrink-0"
        onclick={useCable}
        size="sm"
        variant="outline"
      >
        <CableIcon /> Use USB cable
      </Button>
    {:else}
      <span
        class="ml-auto size-2 shrink-0 animate-pulse rounded-full bg-release"
        aria-hidden="true"
      ></span>
    {/if}
  </div>
{/if}
