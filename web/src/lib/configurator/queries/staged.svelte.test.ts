import type { ResourceReturn } from "runed"
import { describe, expect, it } from "vitest"
import { PendingChanges, Staged } from "./staged.svelte"

/** Minimal stand-in for a runed resource holding the keyboard's value. */
function fakeResource<T>(keyboard: { value: T }) {
  const r = {
    current: keyboard.value as T | undefined,
    mutate(v: T) {
      r.current = v
    },
    async refetch() {
      r.current = keyboard.value
      return r.current
    },
  }
  return r as unknown as ResourceReturn<T> & { current: T | undefined }
}

function setup(start = 1) {
  const keyboard = { value: start }
  const writes: number[] = []
  const resource = fakeResource(keyboard)
  const pending = new PendingChanges()
  const staged = pending.register(
    new Staged(resource, {
      label: "Test",
      perProfile: true,
      describe: (a, b) => [`${a} → ${b}`],
      write: async (_, next) => {
        writes.push(next)
        keyboard.value = next
      },
    }),
  )
  return { keyboard, writes, resource, pending, staged }
}

describe("Staged", () => {
  it("shows an edit without writing it", () => {
    const { staged, pending, resource, writes } = setup()
    staged.stage(() => 5)
    expect(resource.current).toBe(5)
    expect(writes).toEqual([])
    expect(pending.groups).toEqual([{ label: "Test", changes: ["1 → 5"] }])
  })

  it("is no longer pending when set back to the keyboard's value", () => {
    const { staged, pending } = setup()
    staged.stage(() => 5)
    staged.stage(() => 1)
    expect(pending.dirty).toBe(false)
  })

  it("writes on apply and reloads from the keyboard", async () => {
    const { staged, pending, writes, resource } = setup()
    staged.stage(() => 5)
    await pending.apply()
    expect(writes).toEqual([5])
    expect(resource.current).toBe(5)
    expect(pending.dirty).toBe(false)
  })

  it("discard restores the keyboard's value", () => {
    const { staged, pending, resource, writes } = setup()
    staged.stage(() => 5)
    pending.discard()
    expect(resource.current).toBe(1)
    expect(writes).toEqual([])
  })

  it("drops per-profile edits on a profile switch", () => {
    const { staged, pending } = setup()
    staged.stage(() => 5)
    expect(pending.forgetProfile()).toBe(true)
    expect(pending.dirty).toBe(false)
  })

  it("reloads the keyboard's value when a write fails", async () => {
    const keyboard = { value: 1 }
    const resource = fakeResource(keyboard)
    const pending = new PendingChanges()
    const staged = pending.register(
      new Staged(resource, {
        label: "Test",
        perProfile: false,
        describe: () => ["x"],
        write: async () => {
          throw new Error("asleep")
        },
      }),
    )
    staged.stage(() => 5)
    await expect(pending.apply()).rejects.toThrow("asleep")
    expect(resource.current).toBe(1)
    expect(pending.dirty).toBe(false)
  })
})
