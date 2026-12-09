import type { ResourceReturn } from "runed"
import { describe, expect, it } from "vitest"
import { PendingChanges, rebase, Staged } from "./staged.svelte"

/** Minimal stand-in for a runed resource holding the keyboard's value. */
function fakeResource<T>(keyboard: { value: T; readFails?: boolean }) {
  const r = {
    current: keyboard.value as T | undefined,
    error: undefined as Error | undefined,
    mutate(v: T) {
      r.current = v
    },
    // like runed: a failed read keeps `current` and records the error
    async refetch() {
      if (keyboard.readFails) r.error = new Error("read failed")
      else {
        r.error = undefined
        r.current = keyboard.value
      }
      return r.current
    },
  }
  return r as unknown as ResourceReturn<T> & { current: T | undefined }
}

function setup(start = 1) {
  const keyboard: { value: number; readFails?: boolean } = { value: start }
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
    expect(await pending.apply()).toEqual({ applied: 1, total: 1 })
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

  it("keeps the edit pending when the write fails", async () => {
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
    expect(resource.current).toBe(5)
    expect(staged.base).toBe(1)
    expect(pending.dirty).toBe(true)
  })

  it("keeps the edit pending when the keyboard can't be read back", async () => {
    const { staged, pending, keyboard, resource } = setup()
    staged.stage(() => 5)
    keyboard.readFails = true
    await expect(pending.apply()).rejects.toThrow(/unverified/)
    expect(pending.dirty).toBe(true)
    expect(resource.current).toBe(5)
  })

  it("stages nothing while an import or reset holds it", async () => {
    const { staged, pending } = setup()
    await pending.hold(async () => {
      expect(staged.stage(() => 5)).toBe(false)
    })
    expect(pending.dirty).toBe(false)
    expect(staged.stage(() => 5)).toBe(true)
  })

  it("keeps edits that did not land when a write fails part-way", async () => {
    const keyboard = { value: [1, 1, 1] }
    const resource = fakeResource(keyboard)
    const pending = new PendingChanges()
    const staged = pending.register(
      new Staged(resource, {
        label: "Keys",
        perProfile: true,
        describe: () => ["x"],
        write: async (_, next) => {
          // the first key is written, then the keyboard stops answering
          keyboard.value = [next[0], keyboard.value[1], keyboard.value[2]]
          throw new Error("asleep")
        },
      }),
    )
    staged.stage(() => [5, 6, 1])
    await expect(pending.apply()).rejects.toThrow("asleep")
    expect(resource.current).toEqual([5, 6, 1])
    expect(staged.base).toEqual([5, 1, 1])
    expect(pending.dirty).toBe(true)
  })
})

describe("rebase", () => {
  it("puts the edits on top of the values read back", () => {
    expect(rebase([1, 1, 1], [5, 2, 1], [1, 6, 1])).toEqual([5, 6, 1])
    expect(rebase({ a: 1, b: 1 }, { a: 2, b: 3 }, { a: 1, b: 9 })).toEqual({
      a: 2,
      b: 9,
    })
  })
})
