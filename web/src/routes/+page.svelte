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
  import { connect } from "$lib/keyboard/ajazz-keyboard.svelte"
  import { toast } from "svelte-sonner"

  let keyboard: Keyboard | null = $state(null)
  let connecting = $state(false)
  const hasWebHid = typeof navigator !== "undefined" && "hid" in navigator

  const handleConnect = async (choose = false) => {
    connecting = true
    try {
      keyboard = await connect(
        ({ metadata: { name } }) => {
          toast.success(`${name} disconnected.`)
          keyboard = null
        },
        { choose },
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
  <Configurator {keyboard} />
{:else}
  <main class="py-24">
    <div class="mx-auto max-w-7xl px-6">
      <div class="mx-auto max-w-2xl text-center">
        <h1 class="text-5xl font-semibold tracking-tight">ajazz-config</h1>
        <p class="mt-4 text-lg font-medium text-wrap text-muted-foreground">
          Configure the AJAZZ AK680 MAX magnetic keyboard from your browser: key
          mapping, actuation, Rapid Trigger, calibration, lighting and more.
          Works over USB and the 2.4 GHz dongle.
        </p>
        <div class="mt-6 flex items-center justify-center gap-4">
          <Button
            disabled={!hasWebHid || connecting}
            onclick={() => handleConnect()}
            size="lg"
          >
            <CableIcon />
            {connecting ? "Connecting…" : "Connect Keyboard"}
          </Button>
          <Button href="/demo" size="lg" variant="outline">
            <ShapesIcon /> Try Demo
          </Button>
        </div>
        <button
          class="mt-3 text-sm text-muted-foreground underline disabled:opacity-50"
          disabled={!hasWebHid || connecting}
          onclick={() => handleConnect(true)}
        >
          Choose another device (e.g. switch between dongle and USB cable)
        </button>
        {#if !hasWebHid}
          <p class="mt-4 text-sm text-destructive">
            This browser has no WebHID. Use Chrome, Chromium, Edge or Brave.
          </p>
        {/if}
        <p class="mt-8 text-sm text-muted-foreground">
          Over 2.4 GHz, press a key first if the keyboard is asleep. Close the
          official AJAZZ app while using this one.
        </p>
      </div>
    </div>
  </main>
  <Footer />
{/if}
