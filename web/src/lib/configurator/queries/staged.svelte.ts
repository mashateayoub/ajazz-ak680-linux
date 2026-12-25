/*
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version.
 *
 * This program is distributed in the hope that it will be useful, but WITHOUT
 * ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS
 * FOR A PARTICULAR PURPOSE. See the GNU General Public License for more
 * details.
 *
 * You should have received a copy of the GNU General Public License along with
 * this program. If not, see <https://www.gnu.org/licenses/>.
 */

import { Context, type ResourceReturn } from "runed"
import { toast } from "svelte-sonner"

/** JSON with object keys sorted, so property order doesn't matter. */
const canonical = (v: unknown): string =>
  JSON.stringify(v, (_, x) =>
    x && typeof x === "object" && !Array.isArray(x)
      ? Object.fromEntries(
          Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : x,
  )

export const sameValue = (a: unknown, b: unknown) =>
  canonical(a) === canonical(b)

/**
 * Three-way merge: the edits from `base` to `next`, on top of `fresh` (what
 * the keyboard holds now). Parts the user didn't edit take `fresh`.
 */
export function rebase<T>(base: T, fresh: T, next: T): T {
  if (sameValue(next, base)) return fresh
  if (
    Array.isArray(base) &&
    Array.isArray(fresh) &&
    Array.isArray(next) &&
    base.length === next.length &&
    fresh.length === next.length
  )
    return next.map((v, i) => rebase(base[i], fresh[i], v)) as T
  if (
    base &&
    fresh &&
    next &&
    typeof base === "object" &&
    typeof fresh === "object" &&
    typeof next === "object" &&
    !Array.isArray(next)
  ) {
    const out = { ...fresh } as Record<string, unknown>
    for (const k of Object.keys(next))
      out[k] = rebase(
        (base as Record<string, unknown>)[k],
        (fresh as Record<string, unknown>)[k],
        (next as Record<string, unknown>)[k],
      )
    return out as T
  }
  return next
}

export type StagedOptions<T> = {
  /** Lets other sections look this one up (`PendingChanges.find`). */
  id?: string
  /** Section shown in the review list, e.g. "Performance". */
  label: string
  /** Settings that belong to the active profile (dropped on a profile switch). */
  perProfile: boolean
  /** One human-readable line per change from `base` to `next`. */
  describe: (base: T, next: T) => string[]
  /** Write the difference from `base` to `next` to the keyboard. */
  write: (base: T, next: T) => Promise<void>
  /** Run after a successful write (e.g. refetch data that depends on it). */
  after?: () => void
  /** Three-way merge for this setting (default: `rebase`, field by field). */
  merge?: (base: T, fresh: T, next: T) => T
  /**
   * The same for a draft that stays unapplied (`sync`), if `merge` reduces it
   * to what the keyboard would store.
   */
  mergeDraft?: (base: T, fresh: T, next: T) => T
}

/**
 * Edits to a resource that are shown at once but written only on apply.
 *
 * `base` is what the keyboard holds, taken when the first edit is staged; the
 * resource itself shows the edited value. The pending change is the
 * difference between the two, so an edit set back to the keyboard's value
 * is no longer pending.
 */
export class Staged<T> {
  base: T | undefined = $state(undefined)
  /** Set by PendingChanges: why no edit can be staged right now, if so. */
  lockReason: () => string | null = () => null
  /** Re-reading the keyboard after a failed read: no edits meanwhile. */
  reloading = $state(false)
  /**
   * A write was sent but the read-back failed, so the keyboard's values are
   * unknown (`base` may be out of date). Only Apply (retry) or Discard
   * (read again) are possible until a read succeeds.
   */
  unverified = $state(false)
  /** Bumped when the edit is dropped (profile switch), to stop recovery. */
  #generation = 0
  /** Discard, refresh and Apply of this section, one at a time. */
  #reads: Promise<unknown> | undefined
  #serial<R>(fn: () => Promise<R>): Promise<R> {
    // start at once when idle, so the call sees the state it was made in
    const run = this.#reads ? this.#reads.then(fn, fn) : fn()
    const settled: Promise<unknown> = run
      .catch(() => {})
      .finally(() => {
        if (this.#reads === settled) this.#reads = undefined
      })
    this.#reads = settled
    return run
  }
  /** Set by PendingChanges: the app's profile and the keyboard's, for checks. */
  profiles?: { app: () => number; keyboard: () => Promise<number> }

  constructor(
    readonly resource: ResourceReturn<T>,
    readonly options: StagedOptions<T>,
  ) {}

  /** There are reviewable changes (what the Apply bar counts). */
  get dirty() {
    return this.changes.length > 0
  }

  get changes(): string[] {
    const { base } = this
    const next = this.resource.current
    if (base === undefined || next === undefined) return []
    return this.options.describe(base, next)
  }

  /** Show `fn(current)` without writing it. False if nothing is loaded. */
  stage(fn: (current: T) => T): boolean {
    const current = this.resource.current
    if (current === undefined) return false
    const reason = this.reloading
      ? "Reading the keyboard again; try in a moment."
      : this.unverified
        ? `${this.options.label}: the keyboard did not answer the last read. Apply again, or Discard to read it again, before editing.`
        : this.lockReason()
    if (reason) {
      toast.info(reason)
      return false
    }
    const base = this.base ?? current
    const next = fn(current)
    this.resource.mutate(next)
    this.base = sameValue(base, next) ? undefined : base
    return true
  }

  /**
   * Show the keyboard's values again, read fresh. If that read fails the
   * edit stays pending.
   */
  discard(): Promise<void> {
    return this.#serial(() => this.#discard())
  }

  async #discard() {
    const { base } = this
    if (base === undefined) return
    // read the keyboard rather than restoring the snapshot: it may have
    // changed meanwhile (e.g. a lighting shortcut on the keyboard)
    this.reloading = true
    try {
      await this.resource.refetch()
      const fresh = this.resource.current
      if (this.resource.error !== undefined || fresh === undefined)
        throw new Error(
          `${this.options.label}: the keyboard did not answer; the changes are still pending.`,
        )
      this.base = undefined
      this.unverified = false
      // an earlier write did land: refresh what depends on it
      if (!sameValue(fresh, base)) this.options.after?.()
    } finally {
      this.reloading = false
    }
  }

  /**
   * Read the keyboard again because something it depends on changed, keeping
   * any pending edit on top of what is read. If the read fails the edit stays.
   */
  refresh(): Promise<void> {
    return this.#serial(() => this.#refresh())
  }

  async #refresh() {
    const { base } = this
    const next = this.resource.current
    if (base === undefined || next === undefined) {
      // an edit made while reading would be replaced by the value read
      this.reloading = true
      try {
        await this.resource.refetch()
      } finally {
        this.reloading = false
      }
      return
    }
    const generation = this.#generation
    // no edits while reading: they would be replaced by the snapshot above
    this.reloading = true
    try {
      await this.resource.refetch()
    } finally {
      this.reloading = false
    }
    // resolved meanwhile (Discard, Apply or a profile switch): theirs wins
    if (generation !== this.#generation || this.base !== base) return
    const fresh = this.resource.current
    if (this.resource.error !== undefined || fresh === undefined) {
      this.resource.mutate(next)
      return
    }
    const merged = (this.options.merge ?? rebase)(base, fresh, next)
    this.resource.mutate(merged)
    this.base = sameValue(fresh, merged) ? undefined : fresh
  }

  /**
   * Take over what was changed on the keyboard itself (`read` returns it, or
   * undefined if it can't be used). Unlike `refresh` this never blocks an
   * edit, so it can run in the background: edits, also those made while
   * reading, stay on top of the values read. False if it could not be done
   * now (being loaded, written or held).
   */
  sync(read: () => Promise<T | undefined>): Promise<boolean> {
    return this.#serial(async () => {
      if (!this.#syncable()) return false
      const generation = this.#generation
      const profile = this.profiles?.app()
      const fresh = await read()
      if (fresh === undefined) return true
      // the values belong to a profile that is no longer shown
      if (
        generation !== this.#generation ||
        (this.options.perProfile && profile !== this.profiles?.app())
      )
        return true
      if (!this.#syncable()) return false
      const { base } = this
      const shown = this.resource.current as T
      const next =
        base === undefined
          ? fresh
          : (this.options.mergeDraft ?? this.options.merge ?? rebase)(
              base,
              fresh,
              shown,
            )
      if (!sameValue(next, shown)) this.resource.mutate(next)
      if (base !== undefined)
        this.base = sameValue(fresh, next) ? undefined : fresh
      return true
    })
  }

  /**
   * `sync` for a setting of the active profile: values that differ are used
   * only if the keyboard is still on the profile shown.
   */
  syncProfile(read: () => Promise<T>): Promise<boolean> {
    return this.sync(async () => {
      const profile = this.profiles?.app()
      const fresh = await read()
      if (sameValue(fresh, this.base ?? this.resource.current)) return undefined
      return (await this.profiles?.keyboard()) === profile ? fresh : undefined
    })
  }

  /** Something is shown, and nothing else is reading or writing it. */
  #syncable() {
    return (
      this.resource.current !== undefined &&
      !this.resource.loading &&
      !this.unverified &&
      this.lockReason() === null
    )
  }

  /** Drop the pending edit without touching the resource (it is being reloaded). */
  forget() {
    this.base = undefined
    this.unverified = false
    this.#generation++
  }

  /**
   * Write the pending edit, then read the keyboard back and compare.
   * Returns the number of changes written.
   *
   * - Everything the read-back shows as stored is done; edits that did not
   *   land (a write failed part-way, or the keyboard ignored a value) stay
   *   pending on top of the values read back, and Apply reports it.
   * - The read-back fails: the keyboard's state is unknown, the edit stays
   *   pending and unverified until a read succeeds.
   */
  apply(): Promise<number> {
    return this.#serial(() => this.#apply())
  }

  async #apply(): Promise<number> {
    const { base } = this
    const next = this.resource.current
    if (base === undefined || next === undefined) return 0
    const count = this.changes.length
    const generation = this.#generation
    const profile = this.profiles?.app()
    let writeError: unknown
    let failed = false
    try {
      await this.options.write(base, next)
    } catch (err) {
      writeError = err
      failed = true
    }
    await this.resource.refetch()
    // dropped meanwhile (the keyboard switched profile): the resource now
    // holds another profile, so nothing of this edit may be carried over
    if (generation !== this.#generation) {
      if (failed) throw writeError
      return 0 // not verified, so not counted as applied
    }
    const fresh = this.resource.current
    if (this.resource.error !== undefined || fresh === undefined) {
      this.resource.mutate(next)
      this.unverified = true
      throw failed
        ? writeError
        : new Error(
            `${this.options.label}: written, but the keyboard did not answer the read-back, so it is unverified. Press Apply again once it is awake.`,
          )
    }
    // a profile switch on the keyboard that the poll hasn't seen yet: the
    // values read back are another profile's, so they prove nothing
    if (this.options.perProfile && this.profiles) {
      let same = false
      try {
        same = (await this.profiles.keyboard()) === profile
      } catch {
        // can't tell which profile was read: as good as no read-back
      }
      // dropped while the profile was checked: leave the reloaded state alone
      if (generation !== this.#generation) {
        if (failed) throw writeError
        return 0
      }
      if (!same) {
        this.resource.mutate(next)
        this.unverified = true
        throw new Error(
          `${this.options.label}: could not confirm the keyboard stayed on the same profile, so the changes are unverified. Press Apply again, or Discard to read it again.`,
        )
      }
    }
    this.unverified = false
    if (!sameValue(fresh, base)) this.options.after?.()
    const merged = (this.options.merge ?? rebase)(base, fresh, next)
    if (sameValue(fresh, merged)) {
      this.base = undefined
      if (failed) throw writeError
      return count
    }
    // some edits are not on the keyboard: keep them pending
    this.resource.mutate(merged)
    this.base = fresh
    throw failed
      ? writeError
      : new Error(
          `${this.options.label}: the keyboard did not keep every change; the rest are still pending.`,
        )
  }
}

/** How long wake-up recovery waits for reads still running (100 ms × 80). */
const RECOVER_WAIT = 100
const RECOVER_WAIT_TRIES = 80

/** All staged settings, in the order they are written. */
export class PendingChanges {
  #items: Staged<never>[] = []

  constructor(
    readonly profiles?: {
      app: () => number
      keyboard: () => Promise<number>
    },
  ) {}

  applying = $state(false)
  /** Import, reset, profile switch, export or a discard re-read running. */
  #holds = $state(0)

  register<T>(staged: Staged<T>) {
    this.#items.push(staged as unknown as Staged<never>)
    staged.profiles = this.profiles
    staged.lockReason = () =>
      this.applying
        ? "Wait until the changes have been applied."
        : this.#holds > 0
          ? "Wait until the current keyboard operation has finished."
          : null
    return staged
  }

  /** Apply, import or reset running. */
  get busy() {
    return this.applying || this.#holds > 0
  }

  find<T>(id: string): Staged<T> | undefined {
    return this.#items.find((s) => s.options.id === id) as Staged<T> | undefined
  }

  /**
   * Run `fn` with staging and Apply blocked (it writes and reloads by
   * itself). Throws if an Apply is running.
   */
  async hold<T>(fn: () => Promise<T>): Promise<T> {
    if (this.applying)
      throw new Error("Wait until the changes have been applied.")
    this.#holds++
    try {
      return await fn()
    } finally {
      this.#holds--
    }
  }

  get dirty() {
    return this.#items.some((s) => s.dirty)
  }

  /** Review list: one group per section with pending changes. */
  get groups() {
    return this.#items
      .filter((s) => s.dirty)
      .map((s) => ({ label: s.options.label, changes: s.changes }))
      .filter((g) => g.changes.length > 0)
  }

  get count() {
    return this.groups.reduce((n, g) => n + g.changes.length, 0)
  }

  /**
   * Write everything in registration order. Stops at the first failure and
   * rethrows it; sections already written stay written, the rest stay
   * pending. `applied` can be lower than `total` when a profile switch on
   * the keyboard dropped sections that had not been written yet.
   */
  async apply(): Promise<{ applied: number; total: number }> {
    const total = this.count
    let applied = 0
    if (this.busy) return { applied, total }
    this.applying = true
    try {
      for (const s of this.#items) if (s.dirty) applied += await s.apply()
    } finally {
      this.applying = false
    }
    return { applied, total }
  }

  /** Rethrows if a section could not be read again (it stays pending). */
  async discard() {
    // re-reads may run: no Apply or edits until they have settled
    this.#holds++
    let results: PromiseSettledResult<void>[]
    try {
      results = await Promise.allSettled(this.#items.map((s) => s.discard()))
    } finally {
      this.#holds--
    }
    const failed = results.find((r) => r.status === "rejected")
    if (failed) throw (failed as PromiseRejectedResult).reason
  }

  /** Everything is being reloaded from the keyboard (e.g. factory reset). */
  /** Read again every section whose last read failed (the keyboard woke up). */
  recover() {
    for (const s of this.#items) void this.#recover(s)
  }

  async #recover(s: Staged<never>) {
    // a read still running may yet fail (its reply was lost): wait for it
    for (let i = 0; i < RECOVER_WAIT_TRIES && s.resource.loading; i++)
      await new Promise((r) => setTimeout(r, RECOVER_WAIT))
    // sections with edits are left to Apply / Discard, which read them again
    if (s.resource.error !== undefined && !s.resource.loading && !s.base)
      await s.refresh().catch(() => {})
  }

  forgetAll() {
    for (const s of this.#items) s.forget()
  }

  /** The active profile changed: its pending edits no longer apply. */
  forgetProfile(): boolean {
    let dropped = false
    for (const s of this.#items) {
      if (!s.options.perProfile) continue
      dropped ||= s.dirty
      s.forget()
    }
    return dropped
  }
}

export const pendingChangesContext = new Context<PendingChanges>(
  "ajazz-pending-changes",
)
