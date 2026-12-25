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
  import { DownloadIcon, UploadIcon } from "@lucide/svelte"
  import { usesSubLayers } from "$lib/ajazz/advanced"
  import type { KeyTravel } from "$lib/ajazz/device"
  import { decodeMacroKeycode } from "$lib/ajazz/macros"
  import { MATRIX_SIZE, RAPID_TRIGGER } from "$lib/ajazz/protocol"
  import FixedScrollArea from "$lib/components/fixed-scroll-area.svelte"
  import { Button } from "$lib/components/ui/button"
  import { keyboardContext, LAYER_BASE } from "$lib/keyboard"
  import { isProtectedKeycode } from "$lib/keycodes"
  import { cn, type WithoutChildren } from "$lib/utils"
  import { toast } from "svelte-sonner"
  import type { HTMLAttributes } from "svelte/elements"
  import z from "zod"
  import { keymapQueryContext } from "../queries/keymap-query.svelte"
  import { profileQueryContext } from "../queries/profile-query.svelte"
  import { settingsQueryContext } from "../queries/settings-query.svelte"
  import { pendingChangesContext } from "../queries/staged.svelte"
  import { travelQueryContext } from "../queries/travel-query.svelte"

  const {
    class: className,
    ...props
  }: WithoutChildren<HTMLAttributes<HTMLDivElement>> = $props()

  const keyboard = keyboardContext.get()
  const { name, numProfiles } = keyboard.metadata

  const profileQuery = profileQueryContext.get()
  const pending = pendingChangesContext.get()
  const keymapQuery = keymapQueryContext.get()
  const travelQuery = travelQueryContext.get()
  const settingsQuery = settingsQueryContext.get()
  const { current: activeProfile } = $derived(profileQuery.profile)
  let busy = $state(false)

  const u8 = z.int().min(0).max(255)
  const u16 = z.int().min(0).max(0xffff)
  const profileFileSchema = z.object({
    format: z.literal("ajazz-config-profile"),
    version: z.literal(1),
    keyboard: z.string(),
    keymap: z.array(z.int().min(0).max(0xffffffff)).length(MATRIX_SIZE),
    travel: z
      .array(
        z.object({
          actuation: u16,
          release: u16,
          rtPress: u16,
          rtRelease: u16,
          deadZone: u16,
          mode: u8,
        }),
      )
      .length(MATRIX_SIZE),
    lighting: z.object({
      mode: u8,
      brightness: u8,
      speed: u8,
      option: u8,
      rainbow: z.boolean(),
      rgb: z.tuple([u8, u8, u8]),
    }),
  })

  async function exportActive() {
    // the snapshot must not mix in an Apply running at the same time
    if (pending.busy) {
      toast.info("Wait until the changes have been applied.")
      return
    }
    await pending.hold(exportSnapshot)
  }

  async function exportSnapshot() {
    busy = true
    try {
      await profileQuery.locked(async () => {
        // read everything from one profile and make sure it didn't change
        const profile = await keyboard.getProfile()
        const keymap = await keyboard.getKeymap({ profile })
        const travel = await keyboard.getTravel()
        const lighting = await keyboard.getLighting()
        if ((await keyboard.getProfile()) !== profile) {
          throw new Error("the keyboard switched profile while reading")
        }
        const data: z.infer<typeof profileFileSchema> = {
          format: "ajazz-config-profile",
          version: 1,
          keyboard: name,
          keymap: keymap[LAYER_BASE],
          travel,
          lighting,
        }
        const a = document.createElement("a")
        a.href = URL.createObjectURL(
          new Blob([JSON.stringify(data, null, 1)], {
            type: "application/json",
          }),
        )
        a.download = `${name}-profile-${profile + 1}.json`
        a.click()
        URL.revokeObjectURL(a.href)
      })
    } catch (err) {
      toast.error(`Export failed: ${err}`)
    } finally {
      busy = false
    }
  }

  /**
   * Values must fit the keyboard's real travel (0.01 mm units) on every
   * physical key; unused matrix slots keep whatever the export contained.
   */
  function invalidTravel(travel: KeyTravel[]): string | null {
    const lim = keyboard.metadata.travel
    const mm = (v: number) => Math.round(v * 100)
    const ranges: [keyof KeyTravel, number, number][] = [
      ["actuation", 1, mm(lim.max)],
      ["release", 1, mm(lim.max)],
      ["rtPress", 1, mm(lim.rtMax)],
      ["rtRelease", 1, mm(lim.rtMax)],
      ["deadZone", 0, mm(lim.deadZoneMax)],
    ]
    for (const { key } of keyboard.metadata.layout.keymap.flat()) {
      for (const [field, lo, hi] of ranges) {
        const v = travel[key][field]
        if (v < lo || v > hi) {
          const name = keyboard.metadata.keyNames[String(key)] ?? `key ${key}`
          return `the file has ${field} = ${(v / 100).toFixed(2)} mm on ${name} (allowed ${(lo / 100).toFixed(2)}–${(hi / 100).toFixed(2)} mm); nothing was written`
        }
      }
    }
    return null
  }

  function importActive() {
    if (pending.dirty || pending.busy) {
      toast.info("Apply or discard your pending changes before importing.")
      return
    }
    const input = document.createElement("input")
    input.type = "file"
    input.accept = "application/json,.json"
    input.onchange = async () => {
      const file = input.files?.[0]
      if (!file) return
      // edits staged while the file picker was open
      if (pending.dirty || pending.busy) {
        toast.info("Apply or discard your pending changes before importing.")
        return
      }
      // no edits can be staged until the import and its reload are done
      await pending.hold(() => importFile(file))
    }
    input.click()
  }

  async function importFile(file: File) {
    {
      busy = true
      const profile = activeProfile ?? 0
      let wrote = false
      let kept = 0
      try {
        const data = profileFileSchema.parse(JSON.parse(await file.text()))
        const bad = invalidTravel(data.travel)
        if (bad) throw new Error(bad)
        await profileQuery.locked(async () => {
          // everything goes to the profile that was active when import started
          const ensureProfile = async () => {
            if ((await keyboard.getProfile()) !== profile) {
              throw new Error("the keyboard switched profile")
            }
          }
          await ensureProfile()
          const current = await keyboard.getKeymap({ profile })
          const currentTravel = await keyboard.getTravel()
          for (const [key, keycode] of data.keymap.entries()) {
            if (current[LAYER_BASE][key] === keycode) continue
            // never overwrite bindings made in the official app (macros, …),
            // and never write ones this app cannot edit
            // the keycodes of mod-tap, toggle and DKS keys belong to that mode
            if (
              usesSubLayers(currentTravel[key].mode) ||
              usesSubLayers(data.travel[key].mode) ||
              isProtectedKeycode(current[LAYER_BASE][key]) ||
              isProtectedKeycode(keycode) ||
              // the file has the key, but not the macro it plays
              decodeMacroKeycode(keycode) ||
              decodeMacroKeycode(current[LAYER_BASE][key])
            ) {
              kept++
              continue
            }
            await keyboard.setKey({ profile, layer: LAYER_BASE, key, keycode })
            wrote = true
          }
          // Advanced modes (DKS, mod-tap, toggle, snap) depend on settings the
          // file doesn't carry: keep the destination's mode, take only the
          // Rapid Trigger bit from the file.
          const travel = data.travel.map((t, i) => ({
            ...t,
            mode:
              (currentTravel[i].mode & ~RAPID_TRIGGER) |
              (t.mode & RAPID_TRIGGER),
          }))
          await keyboard.restoreTravel(travel, profile)
          wrote = true
          await ensureProfile()
          await keyboard.setLighting(data.lighting, profile)
        })
        toast.success(
          `Imported into profile ${profile + 1}.` +
            (kept
              ? ` ${kept} special key binding(s) were kept as they were.`
              : ""),
        )
      } catch (err) {
        if (err instanceof z.ZodError || err instanceof SyntaxError) {
          toast.error("This file is not a profile exported by this app.")
        } else {
          toast.error(
            `Import stopped: ${err}.` +
              (wrote
                ? " Some settings were already written to the keyboard."
                : ""),
          )
        }
      } finally {
        busy = false
        await Promise.all([
          keymapQuery.keymap.refetch(),
          travelQuery.travel.refetch(),
          settingsQuery.lighting.refetch(),
        ])
      }
    }
  }
</script>

<div
  class={cn("mx-auto flex size-full max-w-3xl flex-col", className)}
  {...props}
>
  <FixedScrollArea class="flex flex-col gap-4 p-4">
    <div class="grid shrink-0 gap-1">
      <h2
        class="font-display text-xs font-semibold tracking-[0.2em] text-muted-foreground uppercase"
      >
        Onboard memory
      </h2>
      <span class="text-sm text-muted-foreground">
        The keyboard stores {numProfiles} profiles, each with its own keymap, key
        travel and lighting. Only the active profile can be edited.
      </span>
    </div>
    <div class="grid grid-cols-2 gap-3 xl:grid-cols-4">
      {#each { length: numProfiles }, profile (profile)}
        {@const active = profile === activeProfile}
        <button
          class="group relative flex aspect-[4/3] flex-col justify-between overflow-hidden rounded-lg border p-4 text-left transition-all disabled:cursor-default {active
            ? 'border-signal/60 bg-signal/10 shadow-[0_0_24px_-10px_var(--signal)]'
            : 'bg-card/70 hover:-translate-y-0.5 hover:border-signal/40'}"
          disabled={active || busy || activeProfile === undefined}
          onclick={() => profileQuery.activate(profile)}
        >
          <span
            class="readout text-5xl leading-none font-semibold {active
              ? 'text-signal'
              : 'text-muted-foreground/50 group-hover:text-foreground'} transition-colors"
          >
            {String(profile + 1).padStart(2, "0")}
          </span>
          <span class="flex items-center justify-between">
            <span
              class="font-display text-sm font-semibold tracking-[0.12em] whitespace-nowrap uppercase"
              >Profile {profile + 1}</span
            >
            {#if active}
              <span
                class="flex items-center gap-1.5 font-display text-[10px] font-bold tracking-[0.18em] text-signal uppercase"
              >
                <span
                  class="size-1.5 animate-pulse rounded-full bg-signal shadow-[0_0_6px_var(--signal)]"
                ></span>
                Active
              </span>
            {:else}
              <span
                class="text-xs text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100"
                >Activate →</span
              >
            {/if}
          </span>
        </button>
      {/each}
    </div>
    <div class="flex items-center gap-2">
      <Button
        disabled={busy}
        onclick={exportActive}
        size="sm"
        variant="outline"
      >
        <DownloadIcon /> Export Active Profile
      </Button>
      <Button
        disabled={busy}
        onclick={importActive}
        size="sm"
        variant="outline"
      >
        <UploadIcon /> Import into Active Profile
      </Button>
    </div>
  </FixedScrollArea>
</div>
