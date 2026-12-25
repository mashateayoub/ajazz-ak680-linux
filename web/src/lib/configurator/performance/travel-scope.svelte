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

<!--
Travel scope: the live depth of one key drawn over time against its
thresholds, like an oscilloscope trace, plus a side view of the switch stem
with the Rapid Trigger distances drawn to scale.
-->
<script lang="ts">
  import { PinOffIcon } from "@lucide/svelte"
  import { RAPID_TRIGGER } from "$lib/ajazz/protocol"
  import { displayTravel, mmToUnits } from "$lib/distance"
  import { keyboardContext } from "$lib/keyboard"
  import { untrack } from "svelte"
  import {
    globalStateContext,
    performanceStateContext,
  } from "../context.svelte"
  import { liveTravelQueryContext } from "../queries/live-travel-query.svelte"
  import { travelQueryContext } from "../queries/travel-query.svelte"
  import {
    initialKeyState,
    simulate,
    stepKey,
    type KeyModelState,
    type Thresholds,
  } from "./travel-model"

  const WINDOW_MS = 6000
  /** auto mode picks a pressed key once it is this deep (0.01 mm) */
  const AUTO_MIN = 30
  /** no new frame for this long = the reading is stale */
  const STALE_MS = 2000

  const keyboard = keyboardContext.get()
  const { metadata } = keyboard
  const full = mmToUnits(metadata.travel.max)
  const globalState = globalStateContext.get()
  const perf = performanceStateContext.get()
  const liveQuery = liveTravelQueryContext.get()
  const { current: travel } = $derived(travelQueryContext.get().travel)
  const live = $derived(liveQuery.current)

  let autoKey: number | null = $state(null)
  const key = $derived(perf.scopeKey ?? autoKey)
  const mode = $derived(
    perf.focus !== null ? "pinned" : perf.keys.size > 0 ? "selected" : "auto",
  )

  const base = $derived(key !== null && travel ? travel[key] : undefined)
  // slider drafts preview on the scope only for a key they will be applied to
  const draft = $derived(key !== null && perf.keys.has(key) ? perf.draft : {})
  const th: Thresholds | undefined = $derived(
    base && {
      actuation: draft.actuation ?? base.actuation,
      release: draft.release ?? base.release,
      rtPress: draft.rtPress ?? base.rtPress,
      rtRelease: draft.rtRelease ?? base.rtRelease,
      rapidTrigger: (base.mode & RAPID_TRIGGER) !== 0,
    },
  )
  const deadZone = $derived(draft.deadZone ?? base?.deadZone ?? 0)
  const model: Thresholds | undefined = $derived(
    th && { ...th, limit: full - deadZone },
  )

  // ---- samples ---------------------------------------------------------------
  type Sample = { t: number; d: number }
  let samples: Sample[] = $state.raw([])
  /** model state before the first retained sample, carried as samples expire */
  let startState: KeyModelState = $state.raw(initialKeyState())
  let lastKey: number | null = null

  // one sample per live-travel reply; only `live` (and the followed key) are
  // dependencies, the buffer itself is updated untracked
  $effect(() => {
    const frame = live
    const pinned = perf.scopeKey
    if (!frame) return
    untrack(() => {
      const t = performance.now()
      if (pinned === null) {
        // follow whichever key is pressed deepest
        let best = -1
        frame.forEach((d, i) => {
          if (d >= AUTO_MIN && (best < 0 || d > frame[best])) best = i
        })
        if (best >= 0 && best !== autoKey) autoKey = best
      }
      const k = pinned ?? autoKey
      if (k !== lastKey) {
        lastKey = k
        samples = []
        startState = initialKeyState()
      }
      if (k === null) return
      const cutoff = t - WINDOW_MS - 500
      const expired = samples.filter((s) => s.t <= cutoff)
      if (expired.length > 0 && model) {
        let st = startState
        for (const e of expired) st = stepKey(st, e.d, model)
        startState = st
      }
      samples = [...samples.filter((s) => s.t > cutoff), { t, d: frame[k] }]
    })
  })

  // scroll the time axis smoothly between samples while the tab is shown
  let now = $state(performance.now())
  $effect(() => {
    if (globalState.tab !== "performance" || !perf.live) return
    let raf = 0
    const tick = () => {
      now = performance.now()
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  })

  // ---- geometry ---------------------------------------------------------------
  let w = $state(0)
  let h = $state(0)
  const PAD = { l: 38, r: 64, t: 10, b: 10 }
  const plotW = $derived(Math.max(0, w - PAD.l - PAD.r))
  const plotH = $derived(Math.max(0, h - PAD.t - PAD.b))
  const y = (d: number) =>
    PAD.t + (Math.max(0, Math.min(full, d)) / full) * plotH
  const x = (t: number) => PAD.l + plotW * (1 - (now - t) / WINDOW_MS)
  const ticks = Array.from(
    { length: Math.floor(full / 50) + 1 },
    (_, i) => i * 50,
  )

  const sim = $derived(
    model
      ? simulate(
          samples.map((s) => s.d),
          model,
          startState,
        )
      : undefined,
  )
  const pressed = $derived(sim?.states.at(-1) ?? false)
  const stale = $derived(
    liveQuery.error !== null ||
      (samples.length > 0 && now - samples.at(-1)!.t > STALE_MS),
  )
  const current = $derived(samples.at(-1)?.d ?? 0)
  const tracePts = $derived(
    samples.map((s) => `${x(s.t).toFixed(1)},${y(s.d).toFixed(1)}`).join(" "),
  )
  const areaPts = $derived(
    samples.length > 1
      ? `${x(samples[0].t).toFixed(1)},${y(0)} ${tracePts} ${x(samples.at(-1)!.t).toFixed(1)},${y(0)}`
      : "",
  )
</script>

<section
  class="flex h-full min-h-56 flex-col overflow-hidden rounded-lg border bg-card/80 shadow-[inset_0_1px_0_oklch(1_0_0/4%)]"
>
  <header class="flex items-center gap-3 border-b px-3 py-2">
    <span
      class="size-2 rounded-full {!perf.live
        ? 'bg-muted-foreground/40'
        : stale
          ? 'bg-release'
          : live
            ? 'animate-pulse bg-signal shadow-[0_0_6px_var(--signal)]'
            : 'bg-muted-foreground/40'}"
      title={stale ? "no fresh travel data" : undefined}
    ></span>
    <h2 class="font-display text-xs font-semibold tracking-[0.2em] uppercase">
      Travel scope
    </h2>
    {#if key !== null}
      <span
        class="rounded border border-signal/40 bg-signal/10 px-1.5 py-0.5 readout text-xs text-signal"
      >
        {metadata.keyNames[String(key)] ?? `#${key}`}
      </span>
    {/if}
    <span class="text-xs text-muted-foreground">
      {#if mode === "pinned"}
        pinned
        <button
          class="ml-1 inline-flex items-center gap-1 underline-offset-2 hover:text-foreground hover:underline"
          onclick={() => (perf.focus = null)}
        >
          <PinOffIcon class="size-3" />unpin
        </button>
      {:else if mode === "selected"}
        first selected key · double-click a key to pin it
      {:else}
        auto: press any key
      {/if}
    </span>
    {#if !keyboard.pushesEvents}
      <span
        class="text-xs text-muted-foreground"
        title="The browser was only allowed to use part of the keyboard. Disconnect, then use “Choose another device” once and pick the keyboard again."
        >· slow feed</span
      >
    {/if}
    <label
      class="ml-auto flex cursor-pointer items-center gap-2 text-xs text-muted-foreground"
    >
      <input
        bind:checked={perf.live}
        class="accent-(--signal)"
        type="checkbox"
      />
      Live feed
    </label>
  </header>

  <div class="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_8.5rem]">
    <div bind:clientWidth={w} bind:clientHeight={h} class="relative min-h-0">
      {#if w > 0 && h > 0}
        <svg
          class="absolute inset-0 size-full"
          role="img"
          aria-label="key travel over time"
        >
          <defs>
            <pattern
              id="dz-hatch"
              width="6"
              height="6"
              patternTransform="rotate(45)"
              patternUnits="userSpaceOnUse"
            >
              <line
                stroke="var(--deadzone)"
                stroke-opacity="0.55"
                stroke-width="2"
                y2="6"
              />
            </pattern>
            <clipPath id="plot-clip">
              <rect height={h} width={plotW + 6} x={PAD.l} y="0" />
            </clipPath>
            <linearGradient id="trace-fill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stop-color="var(--signal)" stop-opacity="0" />
              <stop offset="1" stop-color="var(--signal)" stop-opacity="0.16" />
            </linearGradient>
          </defs>

          <!-- depth grid, 0.5 mm -->
          {#each ticks as t (t)}
            <line
              stroke="var(--border)"
              stroke-dasharray={t % 100 === 0 ? "" : "2 4"}
              x1={PAD.l}
              x2={PAD.l + plotW}
              y1={y(t)}
              y2={y(t)}
            />
            <text
              class="fill-muted-foreground readout text-[10px]"
              dominant-baseline="middle"
              text-anchor="end"
              x={PAD.l - 6}
              y={y(t)}>{(t / 100).toFixed(1)}</text
            >
          {/each}

          {#if th}
            <!-- dead zone at the bottom of the travel -->
            {#if deadZone > 0}
              <rect
                fill="url(#dz-hatch)"
                height={y(full) - y(full - deadZone)}
                width={plotW}
                x={PAD.l}
                y={y(full - deadZone)}
              />
            {/if}
            {#if th.rapidTrigger}
              <!-- Rapid Trigger works everywhere below the actuation point -->
              <rect
                fill="var(--signal)"
                fill-opacity="0.06"
                height={y(full) - y(th.actuation)}
                width={plotW}
                x={PAD.l}
                y={y(th.actuation)}
              />
            {:else}
              <line
                class="transition-all duration-150"
                stroke="var(--release)"
                stroke-dasharray="6 4"
                stroke-width="1.5"
                x1={PAD.l}
                x2={PAD.l + plotW}
                y1={y(th.release)}
                y2={y(th.release)}
              />
              <text
                class="fill-release readout text-[10px] font-semibold"
                dominant-baseline="middle"
                x={PAD.l + plotW + 6}
                y={y(th.release) + (th.release > th.actuation - 12 ? 10 : 0)}
                >REL {displayTravel(th.release)}</text
              >
            {/if}
            <line
              class="transition-all duration-150"
              stroke="var(--signal)"
              stroke-width="1.5"
              x1={PAD.l}
              x2={PAD.l + plotW}
              y1={y(th.actuation)}
              y2={y(th.actuation)}
            />
            <text
              class="fill-signal readout text-[10px] font-semibold"
              dominant-baseline="middle"
              x={PAD.l + plotW + 6}
              y={y(th.actuation) -
                (!th.rapidTrigger && th.release > th.actuation - 12 ? 4 : 0)}
              >{th.rapidTrigger ? "RT" : "ACT"}
              {displayTravel(th.actuation)}</text
            >
          {/if}

          <!-- the trace -->
          <g clip-path="url(#plot-clip)">
            {#if samples.length > 1}
              <polygon fill="url(#trace-fill)" points={areaPts} />
              <polyline
                fill="none"
                points={tracePts}
                stroke="var(--signal)"
                stroke-linejoin="round"
                stroke-width="2"
                style="filter: drop-shadow(0 0 3px var(--signal))"
              />
              {#each sim?.events ?? [] as ev (samples[ev.index].t)}
                {@const s = samples[ev.index]}
                <circle
                  cx={x(s.t)}
                  cy={y(s.d)}
                  fill={ev.pressed ? "var(--signal)" : "var(--release)"}
                  r="3.5"
                  stroke="var(--ambient-base)"
                  stroke-width="1.5"
                />
              {/each}
            {/if}
            {#if samples.length > 0}
              <circle
                cx={x(samples.at(-1)!.t)}
                cy={y(current)}
                fill="var(--signal)"
                r="4"
                style="filter: drop-shadow(0 0 4px var(--signal))"
              />
            {/if}
          </g>
        </svg>
      {/if}
      {#if liveQuery.error && perf.live}
        <div
          class="absolute inset-x-0 top-2 mx-auto w-fit rounded border border-release/40 bg-card px-2 py-1 text-xs text-release"
        >
          Live travel read failed, retrying: {liveQuery.error}
        </div>
      {/if}
      {#if key === null || !th}
        <div
          class="absolute inset-0 grid place-items-center text-sm text-muted-foreground"
        >
          {perf.live
            ? "Press a key, or select one, to see its travel."
            : "Live feed is off."}
        </div>
      {/if}
    </div>

    <!-- side view of the switch, same depth scale -->
    <div class="relative flex flex-col items-center border-l px-2 py-2">
      <div class="text-center">
        <div
          class="readout text-2xl leading-none font-semibold {stale
            ? 'text-muted-foreground line-through decoration-1'
            : ''}"
        >
          {displayTravel(current)}
        </div>
        <div
          class="font-display text-[10px] tracking-[0.2em] text-muted-foreground uppercase"
        >
          mm depth
        </div>
        <div
          class="mt-1.5 rounded px-1.5 py-0.5 font-display text-[10px] font-bold tracking-[0.18em] uppercase transition-colors duration-100 {stale
            ? 'border border-release/50 text-release'
            : pressed
              ? 'bg-signal text-primary-foreground shadow-[0_0_10px_var(--signal)]'
              : 'border border-border text-muted-foreground'}"
        >
          {stale ? "No data" : pressed ? "Pressed" : "Released"}
        </div>
      </div>
      <div class="relative mt-2 w-full flex-1">
        <svg
          class="absolute inset-0 size-full overflow-visible"
          preserveAspectRatio="none"
          viewBox="0 0 100 {full}"
        >
          <!-- housing -->
          <rect
            fill="var(--muted)"
            height={full}
            rx="6"
            width="44"
            x="18"
            y="0"
          />
          {#if th}
            <line
              stroke="var(--signal)"
              vector-effect="non-scaling-stroke"
              x1="12"
              x2="68"
              y1={th.actuation}
              y2={th.actuation}
              style="stroke-width:1.5px"
            />
            {#if !th.rapidTrigger}
              <line
                stroke="var(--release)"
                stroke-dasharray="4 3"
                vector-effect="non-scaling-stroke"
                x1="12"
                x2="68"
                y1={th.release}
                y2={th.release}
                style="stroke-width:1.5px"
              />
            {/if}
            <rect
              fill="url(#dz-hatch)"
              height={deadZone}
              width="44"
              x="18"
              y={full - deadZone}
            />
          {/if}
          <!-- stem, moves with the key -->
          <g
            class="transition-transform duration-100 ease-linear"
            style:transform="translateY({current}px)"
          >
            <rect
              fill="var(--signal)"
              fill-opacity="0.85"
              height={full * 0.08}
              rx="3"
              width="30"
              x="25"
              y={-full * 0.04}
            />
          </g>
          {#if th?.rapidTrigger}
            <!-- RT distances to scale from the current depth: up = release, down = re-press -->
            <g
              class="transition-transform duration-100 ease-linear"
              style:transform="translateY({current}px)"
            >
              <line
                stroke="var(--release)"
                vector-effect="non-scaling-stroke"
                style="stroke-width:2px"
                x1="80"
                x2="80"
                y1="0"
                y2={-th.rtRelease}
              />
              <line
                stroke="var(--release)"
                vector-effect="non-scaling-stroke"
                style="stroke-width:2px"
                x1="74"
                x2="86"
                y1={-th.rtRelease}
                y2={-th.rtRelease}
              />
              <line
                stroke="var(--signal)"
                vector-effect="non-scaling-stroke"
                style="stroke-width:2px"
                x1="92"
                x2="92"
                y1="0"
                y2={th.rtPress}
              />
              <line
                stroke="var(--signal)"
                vector-effect="non-scaling-stroke"
                style="stroke-width:2px"
                x1="86"
                x2="98"
                y1={th.rtPress}
                y2={th.rtPress}
              />
            </g>
          {/if}
        </svg>
      </div>
      {#if th?.rapidTrigger}
        <div
          class="mt-1 grid w-full grid-cols-2 text-center readout text-[10px] leading-tight"
        >
          <span class="text-release">↑ {displayTravel(th.rtRelease)}</span>
          <span class="text-signal">↓ {displayTravel(th.rtPress)}</span>
        </div>
      {/if}
    </div>
  </div>
</section>
