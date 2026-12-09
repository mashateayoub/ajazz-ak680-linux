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
  import type { KeyboardOptions, SleepTimes } from "$lib/ajazz/protocol"
  import CommitSlider from "$lib/components/commit-slider.svelte"
  import FixedScrollArea from "$lib/components/fixed-scroll-area.svelte"
  import Panel from "$lib/components/panel.svelte"
  import Switch from "$lib/components/switch.svelte"
  import { Button } from "$lib/components/ui/button"
  import * as Dialog from "$lib/components/ui/dialog"
  import * as ToggleGroup from "$lib/components/ui/toggle-group"
  import { keyboardContext } from "$lib/keyboard"
  import { cn, type WithoutChildren } from "$lib/utils"
  import type { HTMLAttributes } from "svelte/elements"
  import { profileQueryContext } from "../queries/profile-query.svelte"
  import { settingsQueryContext } from "../queries/settings-query.svelte"

  const {
    class: className,
    ...props
  }: WithoutChildren<HTMLAttributes<HTMLDivElement>> = $props()

  const { demo, wireless, firmwareVersion } = keyboardContext.get()
  const profileQuery = profileQueryContext.get()
  const settingsQuery = settingsQueryContext.get()
  const { current: options } = $derived(settingsQuery.options)
  const { current: sleep } = $derived(settingsQuery.sleep)
  const { current: battery } = $derived(profileQuery.battery)

  const setOptions = (patch: Partial<KeyboardOptions>) =>
    options && settingsQuery.setOptions({ ...options, ...patch })
  const setSleep = (patch: Partial<SleepTimes>) =>
    sleep && settingsQuery.setSleep({ ...sleep, ...patch })

  /** Sleep sliders in minutes; 0 = never. Deep sleep is at least 10 s on the keyboard. */
  const minutes = (s: number) => Math.round(s / 60)
  const showMinutes = (m: number) => (m === 0 ? "never" : `${m} min`)
  const STABILITY = ["Off", "25%", "50%", "75%", "100%"]
</script>

<div
  class={cn("mx-auto flex size-full max-w-6xl flex-col", className)}
  {...props}
>
  <FixedScrollArea class="grid grid-cols-2 items-start gap-4 p-4">
    <div class="flex flex-col gap-4">
      <Panel title="Device">
        <div class="flex items-end gap-6">
          <div class="grid gap-1">
            <span class="text-xs text-muted-foreground">Battery</span>
            {#if battery}
              <div
                class={[
                  "flex items-center gap-3",
                  battery.stale && "opacity-50",
                ]}
              >
                <span class="readout text-3xl leading-none font-semibold"
                  >{battery.level}<span class="text-base text-muted-foreground"
                    >%</span
                  ></span
                >
                <span
                  class="flex h-4 w-24 gap-0.5 rounded-sm border p-0.5"
                  aria-hidden="true"
                >
                  {#each [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as i (i)}
                    <span
                      class="flex-1 rounded-[1px] transition-colors duration-500 {i <
                      Math.round(battery.level / 10)
                        ? battery.level <= 20
                          ? 'bg-deadzone'
                          : 'bg-signal'
                        : 'bg-muted'}"
                    ></span>
                  {/each}
                </span>
              </div>
              {#if battery.stale}
                <span class="text-xs text-muted-foreground"
                  >Last known · keyboard asleep</span
                >
              {/if}
            {:else}
              <span class="readout text-3xl leading-none text-muted-foreground"
                >—</span
              >
            {/if}
          </div>
          <div class="grid gap-1 text-sm">
            <span class="text-xs text-muted-foreground">Link</span>
            <span class="readout"
              >{demo ? "demo" : wireless ? "2.4 GHz" : "USB"}</span
            >
          </div>
          <div class="grid gap-1 text-sm">
            <span class="text-xs text-muted-foreground">Firmware</span>
            <span class="readout"
              >{firmwareVersion.toString(16).padStart(4, "0")}</span
            >
          </div>
        </div>
      </Panel>

      <Panel title="Input">
        <div class="flex flex-col gap-2">
          <div class="grid text-sm">
            <span class="font-semibold">System</span>
            <span class="text-muted-foreground">
              Selects the Fn layer and media keys for Windows or macOS.
            </span>
          </div>
          <ToggleGroup.Root
            bind:value={
              () => options?.os ?? "",
              (v) => v && setOptions({ os: v as KeyboardOptions["os"] })
            }
            disabled={!options}
            type="single"
            variant="outline"
          >
            <ToggleGroup.Item class="px-3" value="win">Windows</ToggleGroup.Item
            >
            <ToggleGroup.Item class="px-3" value="mac">macOS</ToggleGroup.Item>
          </ToggleGroup.Root>
        </div>

        <Switch
          bind:checked={
            () => options?.antiTouch ?? false,
            (v) => setOptions({ antiTouch: v })
          }
          description="Prevents false triggers from desk vibration and evens out switch tolerances near the bottom of the travel."
          disabled={!options}
          id="anti-touch"
          title="Anti-Mistouch Mode"
        />

        <CommitSlider
          bind:committed={
            () => options?.rtStability ?? 0,
            (v) => setOptions({ rtStability: v })
          }
          description="Steadies Rapid Trigger near the bottom of the travel. Higher is steadier but adds a little latency."
          disabled={!options}
          display={(v) => STABILITY[v] ?? String(v)}
          max={4}
          min={0}
          step={1}
          title="Rapid Trigger Stability"
        />
      </Panel>
    </div>

    <div class="flex flex-col gap-4">
      <Panel title="Power">
        {#if !sleep}
          <span class="text-sm text-muted-foreground"
            >Reading sleep timers…</span
          >
        {/if}
        {#if sleep}
          <CommitSlider
            bind:committed={
              () => minutes(sleep.wireless),
              (v) => setSleep({ wireless: v * 60 })
            }
            description="Light sleep after this much idle time on 2.4 GHz."
            display={showMinutes}
            max={60}
            min={0}
            step={1}
            title="2.4 GHz Sleep"
          />
          <CommitSlider
            bind:committed={
              () => minutes(sleep.wirelessDeep),
              (v) => setSleep({ wirelessDeep: v * 60 })
            }
            description="Deep sleep after this much idle time on 2.4 GHz."
            display={showMinutes}
            max={120}
            min={0}
            step={1}
            title="2.4 GHz Deep Sleep"
          />
          <CommitSlider
            bind:committed={
              () => minutes(sleep.bluetooth),
              (v) => setSleep({ bluetooth: v * 60 })
            }
            display={showMinutes}
            max={60}
            min={0}
            step={1}
            title="Bluetooth Sleep"
          />
          <CommitSlider
            bind:committed={
              () => minutes(sleep.bluetoothDeep),
              (v) => setSleep({ bluetoothDeep: v * 60 })
            }
            display={showMinutes}
            max={120}
            min={0}
            step={1}
            title="Bluetooth Deep Sleep"
          />
        {/if}
      </Panel>

      <Panel title="Danger zone" tone="danger">
        <div class="flex flex-col gap-2">
          <div class="grid text-sm text-wrap">
            <span class="text-muted-foreground">
              Restore the keyboard's factory settings. Everything you configured
              on the keyboard is lost.
            </span>
          </div>
          <div>
            <Dialog.Root>
              <Dialog.Trigger>
                {#snippet child({ props })}
                  <Button
                    disabled={demo}
                    size="sm"
                    variant="destructive"
                    {...props}
                  >
                    Factory Reset
                  </Button>
                {/snippet}
              </Dialog.Trigger>
              <Dialog.Content>
                <Dialog.Header>
                  <Dialog.Title>Factory Reset?</Dialog.Title>
                  <Dialog.Description>
                    Are you sure you want to factory reset your keyboard?
                  </Dialog.Description>
                </Dialog.Header>
                <Dialog.Footer>
                  <Dialog.Close>
                    {#snippet child({ props })}
                      <Button size="sm" variant="outline" {...props}
                        >Cancel</Button
                      >
                    {/snippet}
                  </Dialog.Close>
                  <Dialog.Close onclick={() => profileQuery.factoryReset()}>
                    {#snippet child({ props })}
                      <Button size="sm" variant="destructive" {...props}>
                        Factory Reset
                      </Button>
                    {/snippet}
                  </Dialog.Close>
                </Dialog.Footer>
              </Dialog.Content>
            </Dialog.Root>
          </div>
        </div>
      </Panel>
    </div>
  </FixedScrollArea>
</div>
