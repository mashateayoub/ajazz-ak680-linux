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
  import { beforeNavigate } from "$app/navigation"
  import { RAPID_TRIGGER } from "$lib/ajazz/protocol"
  import { mmToUnits } from "$lib/distance"
  import { keyboardContext, type Keyboard } from "$lib/keyboard"
  import { Tabs } from "bits-ui"
  import { onDestroy, untrack } from "svelte"
  import { toast } from "svelte-sonner"
  import {
    CalibrationState,
    calibrationStateContext,
  } from "./calibration/state.svelte"
  import {
    globalStateContext,
    performanceStateContext,
    setConfiguratorStateContext,
  } from "./context.svelte"
  import ConfiguratorLayout from "./layout.svelte"
  import { useCableContext } from "./offline-banner.svelte"
  import { setConfiguratorQueryContext } from "./queries"
  import { KeyboardSync } from "./queries/keyboard-sync"
  import { liveTravelQueryContext } from "./queries/live-travel-query.svelte"
  import { macroQueryContext } from "./queries/macro-query.svelte"
  import { profileQueryContext } from "./queries/profile-query.svelte"
  import { settingsQueryContext } from "./queries/settings-query.svelte"
  import { pendingChangesContext } from "./queries/staged.svelte"
  import { travelQueryContext } from "./queries/travel-query.svelte"
  import { keyTesterContext, KeyTesterState } from "./tester/state.svelte"

  let {
    keyboard,
    canLeave = $bindable(),
    onUseCable,
  }: {
    keyboard: Keyboard
    /** Switch from the dongle to the USB cable (not in the demo). */
    onUseCable?: () => void
    /**
     * Set here: false while edits are pending or calibration runs (with a
     * notice unless `quiet`).
     */
    canLeave?: (quiet?: boolean) => boolean
  } = $props()

  const profilesTab = import("./profiles/profiles-tab.svelte")
  const remapTab = import("./remap/remap-tab.svelte")
  const performanceTab = import("./performance/performance-tab.svelte")
  const advancedTab = import("./advanced/advanced-tab.svelte")
  const macrosTab = import("./macros/macros-tab.svelte")
  const calibrationTab = import("./calibration/calibration-tab.svelte")
  const testerTab = import("./tester/tester-tab.svelte")
  const lightingTab = import("./lighting/lighting-tab.svelte")
  const settingsTab = import("./settings/settings-tab.svelte")

  // svelte-ignore state_referenced_locally
  keyboardContext.set(keyboard)
  setConfiguratorStateContext()
  // svelte-ignore state_referenced_locally
  if (onUseCable) useCableContext.set(onUseCable)
  setConfiguratorQueryContext()
  // above the responsive layout: a relayout must not lose a running calibration
  const calibration = calibrationStateContext.set(new CalibrationState())

  // stop background polling when the keyboard disconnects / the page changes
  const profileQuery = profileQueryContext.get()
  const liveTravelQuery = liveTravelQueryContext.get()
  // one live-travel poller, shared by the Performance caps/scope and Calibration
  const globalState = globalStateContext.get()
  const performanceState = performanceStateContext.get()
  $effect(() => {
    liveTravelQuery.enabled =
      globalState.tab === "calibration" ||
      globalState.tab === "tester" ||
      (globalState.tab === "performance" && performanceState.live)
  })

  // macros take a while to read: only once their tab is opened
  const macroQuery = macroQueryContext.get()
  $effect(() => {
    if (globalState.tab === "macros") macroQuery.wanted = true
  })

  // key tester: counts what happens while its tab is open
  const travelQuery = travelQueryContext.get()
  const tester = keyTesterContext.set(new KeyTesterState())
  const fullTravel = mmToUnits(untrack(() => keyboard.metadata.travel.max))
  const thresholds = (key: number) => {
    const t = travelQuery.applied?.[key]
    return t
      ? {
          ...t,
          rapidTrigger: (t.mode & RAPID_TRIGGER) !== 0,
          limit: fullTravel - t.deadZone,
        }
      : null
  }
  $effect(() => {
    if (globalState.tab !== "tester") return
    untrack(() => tester.resume(liveTravelQuery.current, thresholds))
    return liveTravelQuery.onSample((key, depth, time) => {
      const t = thresholds(key)
      if (t) tester.record(key, depth, time, t)
    })
  })
  // typing there must not scroll the page or click the focused button;
  // Shift+Tab and browser shortcuts keep working
  const captureKey = (ev: KeyboardEvent) => {
    if (globalState.tab !== "tester" || !tester.capture) return
    if (ev.ctrlKey || ev.altKey || ev.metaKey) return
    if (ev.shiftKey && ev.key === "Tab") return
    ev.preventDefault()
  }

  // the lighting can also be changed with Fn shortcuts on the keyboard: look
  // when the tab is opened, when the window is focused again and now and then
  const LIGHTING_SYNC_INTERVAL = 3000
  const settingsQuery = settingsQueryContext.get()
  $effect(() => {
    if (globalState.tab !== "lighting") return
    const sync = () => {
      if (document.visibilityState === "visible")
        void untrack(() => settingsQuery.syncLighting()).catch(() => {})
    }
    sync()
    const timer = setInterval(sync, LIGHTING_SYNC_INTERVAL)
    window.addEventListener("focus", sync)
    return () => {
      clearInterval(timer)
      window.removeEventListener("focus", sync)
    }
  })

  const pending = pendingChangesContext.get()
  // everything else changed on the keyboard is reported by the keyboard
  const keyboardSync = new KeyboardSync(
    // svelte-ignore state_referenced_locally
    keyboard,
    {
      reset: () => profileQuery.reload(),
      profile: async () => {
        await profileQuery.profile.refetch()
        return profileQuery.profile.error === undefined
      },
      options: () => settingsQuery.syncOptions(),
      preset: () => travelQuery.sync(),
      lighting: () => settingsQuery.syncLighting(),
      sleep: () => settingsQuery.syncSleep(),
    },
    { busy: () => pending.busy, profile: () => globalState.profile },
  )

  // closing or reloading the page would lose staged edits (here, not in
  // the header, so it also works while the window is too small)
  const onBeforeUnload = (ev: BeforeUnloadEvent) => {
    // during Apply a draft may be briefly replaced by the values read back
    if (pending.dirty || pending.busy) ev.preventDefault()
  }

  // in-app navigation (browser Back, links) doesn't unload the page
  beforeNavigate(({ cancel, type }) => {
    if (type === "leave" || (!pending.dirty && !pending.busy)) return
    cancel()
    toast.info("Apply or discard your pending changes first.")
  })

  canLeave = (quiet = false) => {
    if (calibration.step !== "idle" || calibration.busy) {
      if (!quiet) toast.info("Finish the calibration first.")
      return false
    }
    if (!pending.dirty && !pending.busy) return true
    if (!quiet) toast.info("Apply or discard your pending changes first.")
    return false
  }

  // the keyboard woke up: read again what failed while it was away
  let wasOnline = true
  $effect(() => {
    const online = keyboard.online
    if (online && !wasOnline) {
      pending.recover()
      toast.success("Keyboard is back.")
    }
    wasOnline = online
  })

  onDestroy(() => {
    profileQuery.dispose()
    liveTravelQuery.dispose()
    keyboardSync.dispose()
  })
</script>

<svelte:window
  onbeforeunload={onBeforeUnload}
  onkeydowncapture={captureKey}
  onkeyupcapture={captureKey}
/>

<ConfiguratorLayout>
  {#await profilesTab then { default: ProfilesTab }}
    <Tabs.Content value="profiles">
      {#snippet child({ props })}
        <ProfilesTab {...props} />
      {/snippet}
    </Tabs.Content>
  {/await}
  {#await remapTab then { default: RemapTab }}
    <Tabs.Content value="remap">
      {#snippet child({ props })}
        <RemapTab {...props} />
      {/snippet}
    </Tabs.Content>
  {/await}
  {#await performanceTab then { default: PerformanceTab }}
    <Tabs.Content value="performance">
      {#snippet child({ props })}
        <PerformanceTab {...props} />
      {/snippet}
    </Tabs.Content>
  {/await}
  {#await advancedTab then { default: AdvancedTab }}
    <Tabs.Content value="advanced">
      {#snippet child({ props })}
        <AdvancedTab {...props} />
      {/snippet}
    </Tabs.Content>
  {/await}
  {#await macrosTab then { default: MacrosTab }}
    <Tabs.Content value="macros">
      {#snippet child({ props })}
        <MacrosTab {...props} />
      {/snippet}
    </Tabs.Content>
  {/await}
  {#await calibrationTab then { default: CalibrationTab }}
    <Tabs.Content value="calibration">
      {#snippet child({ props })}
        <CalibrationTab {...props} />
      {/snippet}
    </Tabs.Content>
  {/await}
  {#await testerTab then { default: TesterTab }}
    <Tabs.Content value="tester">
      {#snippet child({ props })}
        <TesterTab {...props} />
      {/snippet}
    </Tabs.Content>
  {/await}
  {#await lightingTab then { default: LightingTab }}
    <Tabs.Content value="lighting">
      {#snippet child({ props })}
        <LightingTab {...props} />
      {/snippet}
    </Tabs.Content>
  {/await}
  {#await settingsTab then { default: SettingsTab }}
    <Tabs.Content value="settings">
      {#snippet child({ props })}
        <SettingsTab {...props} />
      {/snippet}
    </Tabs.Content>
  {/await}
</ConfiguratorLayout>
