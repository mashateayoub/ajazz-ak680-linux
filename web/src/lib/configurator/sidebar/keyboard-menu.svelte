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
    CableIcon,
    ChevronsUpDownIcon,
    KeyboardIcon,
    LogOutIcon,
  } from "@lucide/svelte"
  import * as DropdownMenu from "$lib/components/ui/dropdown-menu"
  import * as Sidebar from "$lib/components/ui/sidebar"
  import { keyboardContext } from "$lib/keyboard"
  import { toast } from "svelte-sonner"
  import { profileQueryContext } from "../queries/profile-query.svelte"
  import { pendingChangesContext } from "../queries/staged.svelte"

  const keyboard = keyboardContext.get()
  const pending = pendingChangesContext.get()
  /** Leaving would lose staged edits: ask for Apply or Discard first. */
  const canLeave = () => {
    if (!pending.dirty && !pending.busy) return true
    toast.info("Apply or discard your pending changes first.")
    return false
  }
  const {
    demo,
    wireless,
    metadata: { name },
  } = keyboard
  const { current: battery } = $derived(profileQueryContext.get().battery)
</script>

<Sidebar.Menu>
  <Sidebar.MenuItem>
    <DropdownMenu.Root>
      <DropdownMenu.Trigger>
        {#snippet child({ props })}
          <Sidebar.MenuButton
            class="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
            size="lg"
            {...props}
          >
            <div
              class="relative flex aspect-square size-8 items-center justify-center rounded-md border border-signal/30 bg-signal/10 text-signal"
            >
              <KeyboardIcon class="size-4" />
              <!-- link indicator -->
              <span
                class="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-signal shadow-[0_0_6px_var(--signal)]"
              ></span>
            </div>
            <div class="grid flex-1 gap-0.5 text-left leading-tight">
              <span
                class="truncate font-display text-sm font-semibold tracking-wide uppercase"
                >{name}</span
              >
              <span
                class="flex items-center gap-1.5 truncate text-[11px] text-muted-foreground"
              >
                <span class="readout"
                  >{demo ? "DEMO" : wireless ? "2.4 GHz" : "USB"}</span
                >
                {#if battery}
                  <span
                    class={[
                      "flex items-center gap-1",
                      battery.stale && "opacity-50",
                    ]}
                    title={battery.stale
                      ? "Last known level: the keyboard is asleep"
                      : undefined}
                    aria-label="battery {battery.level}%{battery.stale
                      ? ', last known'
                      : ''}"
                  >
                    <span
                      class="relative flex h-2.5 w-5 items-center rounded-[2px] border border-current p-px after:absolute after:-right-[3px] after:h-1 after:w-0.5 after:rounded-r-[1px] after:bg-current"
                    >
                      <span
                        class={[
                          "h-full rounded-[1px] transition-[width] duration-500",
                          battery.level <= 20 ? "bg-deadzone" : "bg-signal",
                        ]}
                        style:width="{battery.level}%"
                      ></span>
                    </span>
                    <span class="readout">{battery.level}%</span>
                  </span>
                {/if}
              </span>
            </div>
            <ChevronsUpDownIcon class="ml-auto" />
          </Sidebar.MenuButton>
        {/snippet}
      </DropdownMenu.Trigger>
      <DropdownMenu.Content
        align="start"
        class="w-(--bits-dropdown-menu-anchor-width) min-w-56 rounded-lg"
      >
        {#if demo}
          <DropdownMenu.Item class="gap-2 p-2">
            {#snippet child({ props })}
              <a
                href="/"
                {...props}
                onclick={(ev) => {
                  if (!canLeave()) ev.preventDefault()
                }}
              >
                <LogOutIcon class="size-4" />
                Exit Demo
              </a>
            {/snippet}
          </DropdownMenu.Item>
        {:else}
          <DropdownMenu.Item
            class="gap-2 p-2"
            onSelect={() =>
              canLeave() &&
              keyboard
                .forget()
                .catch((err) => toast.error(`Disconnect failed: ${err}`))}
          >
            <CableIcon class="size-4" />
            Disconnect
          </DropdownMenu.Item>
        {/if}
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  </Sidebar.MenuItem>
</Sidebar.Menu>
