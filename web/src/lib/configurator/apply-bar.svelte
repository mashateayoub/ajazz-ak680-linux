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
  import { Button } from "$lib/components/ui/button"
  import * as Popover from "$lib/components/ui/popover"
  import { toast } from "svelte-sonner"
  import { pendingChangesContext } from "./queries/staged.svelte"

  const pending = pendingChangesContext.get()
  const count = $derived(pending.count)

  async function apply() {
    const n = count
    try {
      await pending.apply()
      toast.success(`Applied ${n} change${n === 1 ? "" : "s"} to the keyboard.`)
    } catch (err) {
      console.error(err)
      toast.error(`Not everything was applied: ${err}`)
    }
  }

  // closing or reloading the page would lose the staged edits
  const onBeforeUnload = (ev: BeforeUnloadEvent) => {
    if (pending.dirty) ev.preventDefault()
  }
</script>

<svelte:window onbeforeunload={onBeforeUnload} />

{#if count > 0 || pending.applying}
  <div
    class="flex animate-tab-in items-center gap-1.5 rounded-lg border border-release/40 bg-release/10 py-1 pr-1 pl-2.5"
    role="status"
  >
    <Popover.Root>
      <Popover.Trigger
        class="flex items-center gap-2 rounded-md px-1 py-0.5 text-sm hover:bg-release/15"
      >
        <span
          class="size-2 rounded-full bg-release shadow-[0_0_8px_var(--release)] {pending.applying
            ? 'animate-pulse'
            : ''}"
        ></span>
        <span class="font-medium">
          {pending.applying
            ? "Applying…"
            : `${count} unapplied change${count === 1 ? "" : "s"}`}
        </span>
      </Popover.Trigger>
      <Popover.Content align="end" class="w-[28rem] p-0">
        <div class="border-b px-4 py-3">
          <p class="font-display text-sm font-semibold tracking-wide uppercase">
            Review changes
          </p>
          <p class="text-xs text-muted-foreground">
            Nothing below is on the keyboard yet. Apply writes it; Discard goes
            back to the keyboard's values.
          </p>
        </div>
        <div class="max-h-80 overflow-y-auto px-4 py-3">
          {#each pending.groups as group, i (i)}
            <p
              class="mt-2 font-display text-[11px] font-semibold tracking-[0.15em] text-muted-foreground uppercase first:mt-0"
            >
              {group.label}
            </p>
            <ul class="mt-1 flex flex-col gap-1">
              {#each group.changes as change, j (j)}
                <li class="readout text-xs leading-relaxed">{change}</li>
              {/each}
            </ul>
          {/each}
        </div>
      </Popover.Content>
    </Popover.Root>
    <Button
      disabled={pending.applying}
      onclick={() => pending.discard()}
      size="sm"
      variant="ghost"
    >
      Discard
    </Button>
    <Button
      class="bg-signal text-black hover:bg-signal/85"
      disabled={pending.applying}
      onclick={apply}
      size="sm"
    >
      Apply
    </Button>
  </div>
{/if}
