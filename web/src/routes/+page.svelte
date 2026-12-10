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
  import { CableIcon, ShapesIcon } from "@lucide/svelte"
  import Footer from "$lib/components/footer.svelte"
  import { Button } from "$lib/components/ui/button"
  import Configurator from "$lib/configurator/configurator.svelte"
  import type { Keyboard } from "$lib/keyboard"
  import {
    connect,
    connectionOf,
    requestKeyboards,
  } from "$lib/keyboard/ajazz-keyboard.svelte"
  import { onMount } from "svelte"
  import { toast } from "svelte-sonner"

  let keyboard: Keyboard | null = $state(null)
  const PLUG_DELAY = 500
  let canLeave: ((quiet?: boolean) => boolean) | undefined = $state()
  const confirmLeave = () => canLeave?.() ?? true
  let connecting = $state(false)
  const hasWebHid = typeof navigator !== "undefined" && "hid" in navigator

  // decorative press trace for the hero: rest, press, rapid-trigger flutter, release
  const TRACE = (() => {
    const pts: string[] = []
    for (let i = 0; i <= 240; i++) {
      const x = i * 2.5
      const t = i / 240
      let d = 0
      if (t > 0.12 && t < 0.88) {
        const env = Math.min(1, (t - 0.12) / 0.08, (0.88 - t) / 0.08)
        d = env * (0.72 + 0.16 * Math.sin(t * 60) * Math.sin(t * 9))
      }
      pts.push(`${x.toFixed(1)},${(30 + d * 170).toFixed(1)}`)
    }
    return pts.join(" ")
  })()

  // A keyboard plugged in (or the dongle plugged back) that this browser may
  // already use: connect to it without a click. Plugging the cable in while
  // on the dongle offers to switch.
  onMount(() => {
    if (!hasWebHid) return
    const onHidConnect = (e: HIDConnectionEvent) => {
      const kind = connectionOf(e.device)
      if (!kind) return
      if (!keyboard) {
        // give the system a moment to finish setting the device up
        clearTimeout(plugTimer)
        plugTimer = setTimeout(() => {
          if (!keyboard) void handleConnect()
        }, PLUG_DELAY)
      } else if (kind === "wired" && keyboard.wireless) {
        const current = keyboard
        // the keyboard moves to the cable, the dongle can't reach it anymore:
        // follow it unless that would lose something
        if (canLeave?.(true) ?? true) {
          setTimeout(() => {
            void switchTo(current, e.device).then(() => {
              if (keyboard && !keyboard.wireless)
                toast.success("Switched to the USB cable.")
            })
          }, PLUG_DELAY)
          return
        }
        toast.info("USB cable connected.", {
          action: {
            label: "Switch to USB",
            onClick: () => void switchTo(current, e.device),
          },
        })
      }
    }
    navigator.hid.addEventListener("connect", onHidConnect)
    return () => {
      clearTimeout(plugTimer)
      navigator.hid.removeEventListener("connect", onHidConnect)
    }
  })
  let plugTimer: ReturnType<typeof setTimeout> | undefined

  const switchTo = async (from: Keyboard, to: HIDDevice) => {
    if (keyboard !== from) return
    // unplugged again meanwhile: stay on the dongle
    if (!(await navigator.hid.getDevices()).includes(to)) {
      toast.info("The USB cable is no longer connected.")
      return
    }
    // the configurator asks before leaving with unapplied changes
    if (!confirmLeave()) return
    await from.disconnect()
    await handleConnect(false, to)
  }

  // Unplugged (not closed by the user): if the keyboard is still reachable
  // another way (cable pulled, dongle still in), continue there.
  const followUnplug = async (closed: Keyboard) => {
    const devices = await navigator.hid.getDevices()
    const hid = (closed as { hid?: HIDDevice }).hid
    if (!hid || devices.includes(hid)) return
    if (!devices.some((d) => connectionOf(d) !== null)) return
    clearTimeout(plugTimer)
    plugTimer = setTimeout(() => {
      if (!keyboard) void handleConnect()
    }, PLUG_DELAY)
  }

  // first switch to the cable: the browser must be allowed to use it
  const useCable = async () => {
    const current = keyboard
    if (!current || !confirmLeave()) return
    let granted: HIDDevice[]
    try {
      granted = await requestKeyboards(["wired"])
    } catch (err) {
      toast.error(String(err))
      return
    }
    const cable = granted.find((d) => connectionOf(d) === "wired")
    if (cable) await switchTo(current, cable)
  }

  const handleConnect = async (choose = false, device?: HIDDevice) => {
    if (connecting) return
    connecting = true
    try {
      keyboard = await connect(
        (closed) => {
          toast.success(`${closed.metadata.name} disconnected.`)
          keyboard = null
          void followUnplug(closed)
        },
        { choose, hidDevice: device },
      )
      if (keyboard) {
        toast.success(
          `Connected to ${keyboard.metadata.name} (${keyboard.wireless ? "2.4 GHz" : "USB"}).`,
        )
      }
    } catch (err) {
      toast.error(String(err))
    } finally {
      connecting = false
    }
  }
</script>

{#if keyboard}
  <Configurator {keyboard} bind:canLeave onUseCable={useCable} />
{:else}
  <main class="relative flex flex-1 items-center overflow-hidden bench-grid">
    <div
      class="mx-auto grid w-full max-w-7xl items-center gap-12 px-8 py-20 lg:grid-cols-[1.1fr_1fr]"
    >
      <div class="animate-tab-in">
        <p
          class="font-display text-xs font-semibold tracking-[0.28em] text-signal uppercase"
        >
          AK680 MAX · magnetic switch configurator
        </p>
        <h1
          class="mt-4 font-display text-7xl leading-[0.9] font-semibold tracking-tight uppercase"
        >
          Ajazz<br /><span class="text-signal">Config</span>
        </h1>
        <p class="mt-6 max-w-xl text-lg text-muted-foreground">
          Tune actuation and Rapid Trigger to the hundredth of a millimetre,
          watch every key's travel live, remap, light and calibrate. Runs in
          your browser over the 2.4 GHz dongle or USB.
        </p>
        <div class="mt-8 flex flex-wrap items-center gap-3">
          <Button
            class="h-11 px-6 font-display tracking-wider uppercase shadow-[0_0_24px_-6px_var(--signal)]"
            disabled={!hasWebHid || connecting}
            onclick={() => handleConnect()}
            size="lg"
          >
            <CableIcon />
            {connecting ? "Connecting…" : "Connect keyboard"}
          </Button>
          <Button
            class="h-11 px-6 font-display tracking-wider uppercase"
            href="/demo"
            size="lg"
            variant="outline"
          >
            <ShapesIcon /> Try demo
          </Button>
        </div>
        <button
          class="mt-4 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline disabled:opacity-50"
          disabled={!hasWebHid || connecting}
          onclick={() => handleConnect(true)}
        >
          Choose another device (switch between dongle and USB cable)
        </button>
        {#if !hasWebHid}
          <p class="mt-4 text-sm text-destructive">
            This browser has no WebHID. Use Chrome, Chromium, Edge or Brave.
          </p>
        {/if}
        <p class="mt-6 text-xs text-muted-foreground">
          Over 2.4 GHz, press a key first if the keyboard is asleep. Close the
          official AJAZZ app while using this one.
        </p>
      </div>

      <!-- decorative scope -->
      <figure
        aria-hidden="true"
        class="relative hidden rounded-xl border bg-card/80 p-5 shadow-[0_30px_80px_-40px_var(--signal)] lg:block"
      >
        <div class="mb-3 flex items-center gap-2">
          <span
            class="size-2 animate-pulse rounded-full bg-signal shadow-[0_0_6px_var(--signal)]"
          ></span>
          <span
            class="font-display text-[10px] font-semibold tracking-[0.2em] uppercase"
            >Travel scope</span
          >
          <span
            class="ml-auto rounded border border-signal/40 bg-signal/10 px-1.5 readout text-[10px] text-signal"
            >W</span
          >
        </div>
        <svg class="w-full" viewBox="0 0 600 230">
          {#each [30, 72.5, 115, 157.5, 200] as y (y)}
            <line stroke="var(--border)" x1="0" x2="600" y1={y} y2={y} />
          {/each}
          <line
            stroke="var(--signal)"
            stroke-dasharray="4 4"
            x1="0"
            x2="600"
            y1="98"
            y2="98"
          />
          <text class="fill-signal readout text-[11px]" x="532" y="92"
            >RT 0.40</text
          >
          <rect
            fill="var(--deadzone)"
            fill-opacity="0.15"
            height="18"
            width="600"
            x="0"
            y="182"
          />
          <polyline
            class="hero-trace"
            fill="none"
            points={TRACE}
            stroke="var(--signal)"
            stroke-linejoin="round"
            stroke-width="2.5"
            style="filter: drop-shadow(0 0 4px var(--signal))"
          />
        </svg>
        <div class="mt-4 grid grid-cols-3 divide-x border-t pt-4 text-center">
          {#each [["0.01", "mm RT step"], ["4", "profiles"], ["19", "light effects"]] as [v, label] (label)}
            <div>
              <div class="readout text-2xl font-semibold">{v}</div>
              <div
                class="font-display text-[10px] tracking-[0.18em] text-muted-foreground uppercase"
              >
                {label}
              </div>
            </div>
          {/each}
        </div>
      </figure>
    </div>
  </main>
  <Footer />
{/if}

<style>
  .hero-trace {
    stroke-dasharray: 1400;
    stroke-dashoffset: 1400;
    animation: draw 1.8s 0.2s cubic-bezier(0.6, 0, 0.2, 1) forwards;
  }
  @keyframes draw {
    to {
      stroke-dashoffset: 0;
    }
  }
</style>
