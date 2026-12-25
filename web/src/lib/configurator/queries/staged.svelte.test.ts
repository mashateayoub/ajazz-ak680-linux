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

  it("discard restores the keyboard's value", async () => {
    const { staged, pending, resource, writes } = setup()
    staged.stage(() => 5)
    await pending.discard()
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
    // the old baseline may be stale: no edit can cancel the change now
    expect(staged.stage(() => 1)).toBe(false)
    expect(pending.dirty).toBe(true)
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

describe("Staged recovery", () => {
  /** A section whose write fails after changing the keyboard to `landed`. */
  function failing(
    landed: number[],
    extra?: { merge?: (b: number[], f: number[], n: number[]) => number[] },
  ) {
    const keyboard: { value: number[]; readFails?: boolean } = {
      value: [1, 1],
    }
    const resource = fakeResource(keyboard)
    const pending = new PendingChanges()
    const staged = pending.register(
      new Staged(resource, {
        label: "Keys",
        perProfile: true,
        describe: () => ["x"],
        write: async () => {
          keyboard.value = landed
          throw new Error("asleep")
        },
        ...extra,
      }),
    )
    return { keyboard, resource, pending, staged }
  }

  it("does not carry edits over when they may target another layer", async () => {
    const { staged, pending, resource } = failing([1, 1], {
      // like Fn edits after the Fn layer changed: none can be kept
      merge: (_, fresh) => fresh,
    })
    staged.stage(() => [5, 6])
    await expect(pending.apply()).rejects.toThrow("asleep")
    expect(pending.dirty).toBe(false)
    expect(resource.current).toEqual([1, 1])
  })

  it("does not recover edits dropped by a profile switch during Apply", async () => {
    const { staged, pending, keyboard, resource } = failing([9, 9])
    staged.stage(() => [5, 6])
    const applying = pending.apply()
    // the keyboard switched profile while the write was running
    pending.forgetProfile()
    keyboard.value = [7, 7]
    await expect(applying).rejects.toThrow("asleep")
    expect(pending.dirty).toBe(false)
    expect(resource.current).toEqual([7, 7])
  })

  it("discard keeps the edit pending while the keyboard can't be read", async () => {
    const { staged, pending, keyboard } = failing([1, 1])
    staged.stage(() => [5, 6])
    keyboard.readFails = true
    await expect(pending.apply()).rejects.toThrow()
    await expect(pending.discard()).rejects.toThrow(/still pending/)
    expect(pending.dirty).toBe(true)
    keyboard.readFails = false
    await pending.discard()
    expect(pending.dirty).toBe(false)
  })
})

describe("Staged verification", () => {
  it("keeps a value the keyboard ignored pending", async () => {
    const keyboard = { value: [1, 1] }
    const resource = fakeResource(keyboard)
    const pending = new PendingChanges()
    const staged = pending.register(
      new Staged(resource, {
        label: "Keys",
        perProfile: true,
        describe: () => ["x"],
        // the keyboard stores the first key but ignores the second
        write: async (_, next) => {
          keyboard.value = [next[0], keyboard.value[1]]
        },
      }),
    )
    staged.stage(() => [5, 6])
    await expect(pending.apply()).rejects.toThrow(/did not keep every change/)
    expect(staged.base).toEqual([5, 1])
    expect(resource.current).toEqual([5, 6])
  })

  it("blocks Apply while Discard reads the keyboard again", async () => {
    let release: () => void = () => {}
    const keyboard: { value: number; readFails?: boolean } = { value: 1 }
    const resource = fakeResource(keyboard)
    const pending = new PendingChanges()
    const staged = pending.register(
      new Staged(resource, {
        label: "Test",
        perProfile: false,
        describe: () => ["x"],
        write: async (_, next) => {
          keyboard.value = next
        },
      }),
    )
    staged.stage(() => 5)
    keyboard.readFails = true
    await expect(pending.apply()).rejects.toThrow(/unverified/)
    keyboard.readFails = false
    const slowRefetch = resource.refetch
    resource.refetch = async () => {
      await new Promise<void>((r) => (release = r))
      return slowRefetch()
    }
    const discarding = pending.discard()
    expect(pending.busy).toBe(true)
    expect(await pending.apply()).toEqual({ applied: 0, total: 1 })
    release()
    await discarding
    expect(pending.busy).toBe(false)
    expect(pending.dirty).toBe(false)
    expect(resource.current).toBe(5)
  })
})

describe("Staged profile check", () => {
  it("doesn't trust a read-back from another profile", async () => {
    const keyboard = { value: 1 }
    let keyboardProfile = 0
    const resource = fakeResource(keyboard)
    const pending = new PendingChanges({
      app: () => 0,
      keyboard: async () => keyboardProfile,
    })
    const staged = pending.register(
      new Staged(resource, {
        label: "Lighting",
        perProfile: true,
        describe: (a, b) => [`${a} → ${b}`],
        write: async () => {
          // switched on the keyboard before the write; profile 2 has value 5
          keyboardProfile = 1
          keyboard.value = 5
        },
      }),
    )
    staged.stage(() => 5)
    await expect(pending.apply()).rejects.toThrow(/same profile/)
    // not cleared by the matching value of the other profile
    expect(pending.dirty).toBe(true)
  })

  it("leaves a section usable when the profile switches during the check", async () => {
    const keyboard = { value: 1 }
    const resource = fakeResource(keyboard)
    const pending = new PendingChanges({
      app: () => 0,
      keyboard: async () => {
        // the poll sees the switch while Apply is checking the profile
        keyboard.value = 7
        await resource.refetch()
        pending.forgetProfile()
        return 1
      },
    })
    const staged = pending.register(
      new Staged(resource, {
        label: "Lighting",
        perProfile: true,
        describe: (a, b) => [`${a} → ${b}`],
        write: async () => {},
      }),
    )
    staged.stage(() => 5)
    await pending.apply()
    expect(resource.current).toBe(7)
    expect(staged.unverified).toBe(false)
    expect(pending.dirty).toBe(false)
    expect(staged.stage(() => 3)).toBe(true)
  })
})

describe("Staged refresh", () => {
  it("keeps the pending edit on top of the values read again", async () => {
    const keyboard = { value: { a: 1, b: 1 } }
    const resource = fakeResource(keyboard)
    const staged = new Staged(resource, {
      label: "Remap",
      perProfile: true,
      describe: (x, y) =>
        JSON.stringify(x) === JSON.stringify(y) ? [] : ["changed"],
      write: async () => {},
    })
    staged.stage((v) => ({ ...v, a: 5 }))
    keyboard.value = { a: 1, b: 9 }
    await staged.refresh()
    expect(resource.current).toEqual({ a: 5, b: 9 })
    expect(staged.base).toEqual({ a: 1, b: 9 })
  })

  it("keeps the pending edit when the read fails", async () => {
    const { staged, keyboard, resource } = setup()
    staged.stage(() => 5)
    keyboard.readFails = true
    await staged.refresh()
    expect(resource.current).toBe(5)
    expect(staged.dirty).toBe(true)
  })

  it("does not bring back an edit that was discarded meanwhile", async () => {
    const { staged, resource } = setup()
    staged.stage(() => 5)
    const refreshing = staged.refresh()
    await staged.discard()
    await refreshing
    expect(resource.current).toBe(1)
    expect(staged.dirty).toBe(false)
  })
})

describe("Staged sync", () => {
  type V = { a: number; b: number }
  function setupSync() {
    const keyboard = { value: { a: 1, b: 1 } as V }
    const resource = fakeResource(keyboard)
    const pending = new PendingChanges()
    const staged = pending.register(
      new Staged(resource, {
        label: "Lighting",
        perProfile: true,
        describe: (x, y) =>
          JSON.stringify(x) === JSON.stringify(y) ? [] : ["changed"],
        write: async (_, next) => void (keyboard.value = next),
      }),
    )
    const read = async () => keyboard.value
    return { keyboard, resource, pending, staged, read }
  }

  it("shows what changed on the keyboard", async () => {
    const { keyboard, resource, staged, read } = setupSync()
    keyboard.value = { a: 1, b: 7 }
    await staged.sync(read)
    expect(resource.current).toEqual({ a: 1, b: 7 })
    expect(staged.dirty).toBe(false)
  })

  it("keeps edits on top, also one made while reading", async () => {
    const { keyboard, resource, staged, read } = setupSync()
    keyboard.value = { a: 1, b: 7 }
    const syncing = staged.sync(read)
    expect(staged.stage((v) => ({ ...v, a: 5 }))).toBe(true)
    await syncing
    expect(resource.current).toEqual({ a: 5, b: 7 })
    expect(staged.base).toEqual({ a: 1, b: 7 })
    expect(staged.dirty).toBe(true)
  })

  it("drops an edit the keyboard was set to meanwhile", async () => {
    const { keyboard, staged, read } = setupSync()
    staged.stage((v) => ({ ...v, a: 5 }))
    keyboard.value = { a: 5, b: 1 }
    await staged.sync(read)
    expect(staged.dirty).toBe(false)
    expect(staged.base).toBeUndefined()
  })

  it("keeps a draft the keyboard's new effect can't store", async () => {
    const { keyboard, resource, staged, read } = setupSync()
    // like Custom picture (a = 13), which forces the brightness (b)
    const store = (v: V) => (v.a === 13 ? { ...v, b: 4 } : v)
    staged.options.merge = (base, fresh, next) =>
      store(rebase(base, fresh, next))
    staged.options.mergeDraft = rebase
    staged.stage((v) => ({ ...v, b: 2 }))
    keyboard.value = { a: 13, b: 4 }
    await staged.sync(read)
    expect(resource.current).toEqual({ a: 13, b: 2 })
    keyboard.value = { a: 3, b: 1 }
    await staged.sync(read)
    expect(resource.current).toEqual({ a: 3, b: 2 })
    expect(staged.dirty).toBe(true)
  })

  it("does nothing when nothing usable was read or it is held", async () => {
    const { keyboard, resource, pending, staged, read } = setupSync()
    await staged.sync(async () => undefined)
    keyboard.value = { a: 9, b: 9 }
    await pending.hold(() => staged.sync(read))
    expect(resource.current).toEqual({ a: 1, b: 1 })
  })

  it("takes over a global setting even if the profile switches meanwhile", async () => {
    for (const perProfile of [true, false]) {
      const keyboard = { value: 1 }
      const resource = fakeResource(keyboard)
      let profile = 0
      const pending = new PendingChanges({
        app: () => profile,
        keyboard: async () => profile,
      })
      const staged = pending.register(
        new Staged(resource, {
          label: "Test",
          perProfile,
          describe: () => [],
          write: async () => {},
        }),
      )
      const syncing = staged.sync(async () => 2)
      profile = 1
      expect(await syncing).toBe(true)
      expect(resource.current).toBe(perProfile ? 1 : 2)
    }
  })

  it("ignores values read before a profile switch", async () => {
    const { keyboard, resource, pending, staged, read } = setupSync()
    keyboard.value = { a: 2, b: 2 }
    const syncing = staged.sync(read)
    pending.forgetProfile()
    await syncing
    expect(resource.current).toEqual({ a: 1, b: 1 })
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
