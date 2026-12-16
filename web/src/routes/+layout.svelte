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
  import { Toaster } from "$lib/components/ui/sonner"
  import "../app.css"
  import "@fontsource-variable/ibm-plex-sans/wght.css"
  import "@fontsource-variable/jetbrains-mono/wght.css"
  import "@fontsource/chakra-petch/500.css"
  import "@fontsource/chakra-petch/600.css"
  import { ModeWatcher } from "mode-watcher"

  let { children } = $props()
</script>

<svelte:head>
  <title>ajazz-config</title>
  <meta
    name="description"
    content="A web configurator for the AJAZZ AK680 MAX keyboard"
  />
  <link rel="icon" href="/favicon.ico" type="image/x-icon" sizes="48x48" />
  <link rel="icon" href="/icon0.svg" type="image/svg+xml" sizes="any" />
  <link rel="icon" href="/icon1.png" type="image/png" sizes="96x96" />
  <link
    rel="apple-touch-icon"
    href="/apple-icon.png"
    type="image/png"
    sizes="180x180"
  />
  <link rel="manifest" href="/manifest.json" />
</svelte:head>

<ModeWatcher defaultMode="dark" />
<Toaster />
<!-- refraction for the glass keycaps (.keycap backdrop-filter) -->
<svg class="pointer-events-none absolute size-0" aria-hidden="true">
  <filter id="glass-refract" x="0" y="0" width="100%" height="100%">
    <feTurbulence
      type="fractalNoise"
      baseFrequency="0.012 0.018"
      numOctaves="2"
      seed="7"
      result="noise"
    />
    <feGaussianBlur in="noise" stdDeviation="2" result="soft" />
    <feDisplacementMap
      in="SourceGraphic"
      in2="soft"
      scale="18"
      xChannelSelector="R"
      yChannelSelector="G"
    />
  </filter>
</svg>
<div class="relative flex min-h-svh flex-col bg-background font-sans">
  {@render children?.()}
</div>
