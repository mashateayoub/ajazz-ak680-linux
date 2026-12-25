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
  import * as KeyboardEditor from "$lib/components/keyboard-editor"
  import { Button } from "$lib/components/ui/button"
  import type { WithoutChildren } from "$lib/utils"
  import type { ComponentProps } from "svelte"
  import { keyTesterContext } from "./state.svelte"
  import TesterKeyboard from "./tester-keyboard.svelte"
  import TesterMenu from "./tester-menu.svelte"

  const {
    ...props
  }: WithoutChildren<ComponentProps<typeof KeyboardEditor.Root>> = $props()

  const tester = keyTesterContext.get()
</script>

<KeyboardEditor.Root {...props}>
  <KeyboardEditor.Pane>
    <TesterKeyboard />
    <KeyboardEditor.Menubar>
      <div class="flex items-center gap-3">
        <Button
          disabled={tester.deepest.size === 0}
          onclick={() => tester.reset()}
          size="sm"
          variant="outline">Reset</Button
        >
        <span class="text-sm text-muted-foreground">
          Press every key all the way down once. The colour shows the deepest
          point reached.
        </span>
      </div>
      <KeyboardEditor.LayoutDialog />
    </KeyboardEditor.Menubar>
  </KeyboardEditor.Pane>
  <KeyboardEditor.Handle />
  <KeyboardEditor.Pane>
    <KeyboardEditor.Container>
      <TesterMenu />
    </KeyboardEditor.Container>
  </KeyboardEditor.Pane>
</KeyboardEditor.Root>
