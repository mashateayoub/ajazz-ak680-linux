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
  import FixedScrollArea from "$lib/components/fixed-scroll-area.svelte"
  import { Button } from "$lib/components/ui/button"
  import { keyboardContext } from "$lib/keyboard"
  import { toast } from "svelte-sonner"
  import { displayLayoutContext } from "../context.svelte"
  import { liveTravelQueryContext } from "../queries/live-travel-query.svelte"
  import { travelQueryContext } from "../queries/travel-query.svelte"
  import { calibrationStateContext, FULL_TRAVEL_SHARE } from "./state.svelte"

  const keyboard = keyboardContext.get()
  const calibration = calibrationStateContext.get()
  const liveTravelQuery = liveTravelQueryContext.get()
  const travelQuery = travelQueryContext.get()
  const allKeys = $derived(
    displayLayoutContext.get().displayKeys.map(({ key }) => key),
  )
  const full = Math.round(keyboard.metadata.travel.max * 100)
  const done = $derived(
    allKeys.filter(
      (k) => (calibration.deepest.get(k) ?? 0) >= full * FULL_TRAVEL_SHARE,
    ).length,
  )

  async function calibrateRest() {
    calibration.step = "rest"
    try {
      await keyboard.calibrateRest(true)
      await new Promise((r) => setTimeout(r, 2000))
      await keyboard.calibrateRest(false)
      toast.success("Rest position calibrated.")
    } catch (err) {
      toast.error(`Calibration failed: ${err}`)
    } finally {
      calibration.step = "idle"
    }
  }

  async function startTravel() {
    calibration.busy = true
    try {
      calibration.deepest.clear()
      await keyboard.calibrateTravel(true)
      calibration.step = "travel"
    } catch (err) {
      toast.error(`Could not start calibration: ${err}`)
    } finally {
      calibration.busy = false
    }
  }

  async function finishTravel() {
    calibration.busy = true
    try {
      await keyboard.calibrateTravel(false)
      // leave calibration mode only once the keyboard confirmed the stop
      calibration.step = "idle"
      toast.success("Full-travel calibration saved.")
      // keep unapplied Performance edits on screen
      if (!travelQuery.stagedTravel.dirty) travelQuery.travel.refetch()
    } catch (err) {
      toast.error(`Could not finish calibration (press Finish again): ${err}`)
    } finally {
      calibration.busy = false
    }
  }
</script>

<div class="grid size-full grid-cols-[minmax(0,1fr)_24rem]">
  <FixedScrollArea class="flex flex-col gap-6 p-4 text-sm">
    <div class="flex flex-col gap-2">
      <span class="font-semibold">1. Rest position</span>
      <span class="text-muted-foreground">
        Don't touch the keyboard. Each switch's position at rest is measured for
        two seconds.
      </span>
      <div>
        <Button
          disabled={keyboard.demo || calibration.step !== "idle"}
          onclick={calibrateRest}
          size="sm"
          variant="outline"
        >
          {calibration.step === "rest"
            ? "Measuring…"
            : "Calibrate Rest Position"}
        </Button>
      </div>
    </div>
    <div class="flex flex-col gap-2">
      <span class="font-semibold">2. Full travel</span>
      <span class="text-muted-foreground">
        Start, then press every key slowly all the way down once. Keys turn
        green when they have reached the bottom. Finish to save.
      </span>
      <div class="flex items-center gap-2">
        {#if calibration.step === "travel"}
          <Button onclick={finishTravel} size="sm"
            >Finish ({done}/{allKeys.length} keys)</Button
          >
        {:else}
          <Button
            disabled={keyboard.demo || calibration.step !== "idle"}
            onclick={startTravel}
            size="sm"
            variant="outline"
          >
            Start Full-Travel Calibration
          </Button>
        {/if}
      </div>
    </div>
  </FixedScrollArea>
  <FixedScrollArea
    class="flex flex-col gap-2 p-4 text-sm text-muted-foreground"
  >
    <p>
      Calibrate after changing switches, or if keys trigger too early, too late
      or not at all.
    </p>
    {#if liveTravelQuery.error}
      <p class="text-destructive">{liveTravelQuery.error}</p>
    {/if}
  </FixedScrollArea>
</div>
