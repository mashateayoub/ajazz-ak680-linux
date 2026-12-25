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
<!-- Back up the whole keyboard to a file, and restore such a file. -->
<script lang="ts">
  import { ArchiveIcon, ArchiveRestoreIcon } from "@lucide/svelte"
  import {
    backupGaps,
    createBackup,
    parseBackup,
    restoreBackup,
    type Backup,
  } from "$lib/backup"
  import { pickJson, saveJson } from "$lib/backup/file"
  import Panel from "$lib/components/panel.svelte"
  import { Button } from "$lib/components/ui/button"
  import * as Dialog from "$lib/components/ui/dialog"
  import { keyboardContext } from "$lib/keyboard"
  import { toast } from "svelte-sonner"
  import { profileQueryContext } from "../queries/profile-query.svelte"
  import { pendingChangesContext } from "../queries/staged.svelte"

  const keyboard = keyboardContext.get()
  const profileQuery = profileQueryContext.get()
  const pending = pendingChangesContext.get()

  let progress: { step: string; done: number } | null = $state(null)
  const report = (step: string, done: number) => (progress = { step, done })
  const message = (err: unknown) =>
    err instanceof Error ? err.message : String(err)

  const save = (backup: Backup, what = "backup") =>
    saveJson(
      `${keyboard.metadata.name}-${what}-${backup.createdAt.slice(0, 16).replace(":", "")}.json`,
      backup,
    )

  /** False (and says why) if another operation or pending edits are in the way. */
  function free(edits: boolean) {
    if (pending.busy || profileQuery.locks > 0)
      toast.info("Wait until the current keyboard operation has finished.")
    else if (edits && pending.dirty)
      toast.info("Apply or discard your pending changes first.")
    else return true
    return false
  }

  async function backUp() {
    if (!free(false)) return
    try {
      const backup = await profileQuery.tour(() =>
        createBackup(keyboard, report),
      )
      save(backup)
      const gaps = backupGaps(backup)
      if (gaps.length > 0)
        toast.warning(
          `Backup saved, without what only the official app understands: ${gaps.join(", ")}.`,
        )
      else toast.success("Backup saved.")
    } catch (err) {
      toast.error(`No backup was made: ${message(err)}`)
    } finally {
      progress = null
    }
  }

  /** Read from a file, waiting for the user to confirm. */
  let candidate: Backup | null = $state.raw(null)
  const choose = () =>
    pickJson(async (file) => {
      try {
        candidate = parseBackup(await file.text(), keyboard)
      } catch (err) {
        toast.error(message(err))
      }
    })
  const hex = (firmware: number) => firmware.toString(16).padStart(4, "0")

  let before: Backup | null = $state.raw(null)
  let outcome: { error?: string; differences: string[] } | null =
    $state.raw(null)

  async function restore() {
    const backup = candidate
    candidate = null
    if (!backup || !free(true)) return
    before = null
    outcome = null
    try {
      const { differences } = await profileQuery.tour(
        () => restoreBackup(keyboard, backup, report, (b) => (before = b)),
        { writes: true },
      )
      outcome = { differences }
    } catch (err) {
      outcome = { error: message(err), differences: [] }
    } finally {
      progress = null
    }
  }
</script>

<Panel class="mt-2" title="Whole keyboard">
  <p class="text-sm text-muted-foreground">
    One file with all profiles, both Fn layers, macros, pictures, power and
    input settings. The keyboard goes through its profiles meanwhile; don't
    unplug it or switch profiles.
  </p>
  <div class="flex items-center gap-2">
    <Button
      disabled={progress !== null}
      onclick={backUp}
      size="sm"
      variant="outline"><ArchiveIcon /> Back Up</Button
    >
    <Button
      disabled={progress !== null}
      onclick={() => free(true) && choose()}
      size="sm"
      variant="outline"><ArchiveRestoreIcon /> Restore…</Button
    >
  </div>
  {#if progress}
    <div class="grid gap-1.5" role="status">
      <span class="text-sm first-letter:uppercase">{progress.step}…</span>
      <div class="h-1 overflow-hidden rounded-full bg-muted">
        <div
          class="h-full bg-signal transition-[width]"
          style:width="{Math.round(progress.done * 100)}%"
        ></div>
      </div>
    </div>
  {:else if outcome}
    <div class="grid gap-2 text-sm" role="status">
      {#if outcome.error}
        <p class="text-destructive">Restoring stopped: {outcome.error}</p>
        {#if before}
          <p class="text-muted-foreground">
            Some settings may already have been written. Restore again, or go
            back with the settings from before.
          </p>
        {/if}
      {:else if outcome.differences.length === 0}
        <p>Restored. Everything reads back as in the file.</p>
      {:else}
        <p>Restored, but this reads back different from the file:</p>
        <ul class="list-disc pl-5 text-muted-foreground">
          {#each outcome.differences as line (line)}
            <li>{line}</li>
          {/each}
        </ul>
      {/if}
      {#if before}
        <div>
          <Button
            onclick={() => before && save(before, "before-restore")}
            size="sm"
            variant="outline">Save the settings from before</Button
          >
        </div>
      {/if}
    </div>
  {/if}
</Panel>

<Dialog.Root
  bind:open={() => candidate !== null, (open) => !open && (candidate = null)}
>
  <Dialog.Content>
    {#if candidate}
      {@const gaps = backupGaps(candidate)}
      <Dialog.Header>
        <Dialog.Title>Restore this backup?</Dialog.Title>
        <Dialog.Description>
          Made on {new Date(candidate.createdAt).toLocaleString()}. All
          profiles, Fn layers, macros, pictures and settings on the keyboard are
          replaced.
        </Dialog.Description>
      </Dialog.Header>
      {#if candidate.keyboard.firmware !== keyboard.firmwareVersion}
        <p class="text-actuation text-sm">
          It was made with firmware {hex(candidate.keyboard.firmware)}; the
          keyboard now has {hex(keyboard.firmwareVersion)}. Some settings may
          not fit.
        </p>
      {/if}
      {#if gaps.length > 0}
        <p class="text-sm text-muted-foreground">
          Not in the file, and left as they are: {gaps.join(", ")}.
        </p>
      {/if}
      <Dialog.Footer>
        <Button onclick={() => (candidate = null)} size="sm" variant="outline"
          >Cancel</Button
        >
        <Button onclick={restore} size="sm">Restore</Button>
      </Dialog.Footer>
    {/if}
  </Dialog.Content>
</Dialog.Root>
