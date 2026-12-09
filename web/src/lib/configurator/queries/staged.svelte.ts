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

const sameValue = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b)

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
  /**
   * After a failed write: may the edits that did not land be kept on top of
   * the values read back? (No if they would now target something else.)
   */
  canRebase?: () => boolean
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
  /** Bumped when the edit is dropped (profile switch), to stop recovery. */
  #generation = 0

  constructor(
    readonly resource: ResourceReturn<T>,
    readonly options: StagedOptions<T>,
  ) {}

  /** The edited value differs from the keyboard's. */
  get dirty() {
    const { base } = this
    const next = this.resource.current
    return base !== undefined && next !== undefined && !sameValue(base, next)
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
   * Show the keyboard's values again. If the last read failed, `base` may be
   * out of date: read again, and keep the edit pending until that works.
   */
  async discard() {
    if (this.base === undefined) return
    if (this.resource.error === undefined) {
      this.resource.mutate(this.base)
      this.base = undefined
      return
    }
    this.reloading = true
    try {
      await this.resource.refetch()
      if (this.resource.error !== undefined)
        throw new Error(
          `${this.options.label}: the keyboard did not answer; the changes are still pending.`,
        )
      this.base = undefined
    } finally {
      this.reloading = false
    }
  }

  /** Drop the pending edit without touching the resource (it is being reloaded). */
  forget() {
    this.base = undefined
    this.#generation++
  }

  /**
   * Write the pending edit, then reload the resource so it shows what is
   * really on the keyboard. Returns the number of changes written.
   *
   * - A write fails part-way (several commands): edits that did not land
   *   stay pending, on top of the values read back.
   * - The read-back fails: the keyboard's state is unknown, so the edit
   *   stays pending and Apply reports it as unverified.
   */
  async apply(): Promise<number> {
    const { base } = this
    const next = this.resource.current
    if (base === undefined || next === undefined) return 0
    const count = this.changes.length
    const generation = this.#generation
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
      return count
    }
    const fresh = this.resource.current
    if (this.resource.error !== undefined || fresh === undefined) {
      this.resource.mutate(next)
      throw failed
        ? writeError
        : new Error(
            `${this.options.label}: written, but the keyboard did not answer the read-back, so it is unverified. Press Apply again once it is awake.`,
          )
    }
    if (failed) {
      if (this.options.canRebase && !this.options.canRebase()) {
        this.base = undefined
        throw writeError
      }
      const merged = rebase(base, fresh, next)
      this.resource.mutate(merged)
      this.base = sameValue(fresh, merged) ? undefined : fresh
      throw writeError
    }
    this.base = undefined
    this.options.after?.()
    return count
  }
}

/** All staged settings, in the order they are written. */
export class PendingChanges {
  #items: Staged<never>[] = []
  applying = $state(false)
  /** Import or factory reset running: they reload everything afterwards. */
  #holds = $state(0)

  register<T>(staged: Staged<T>) {
    this.#items.push(staged as unknown as Staged<never>)
    staged.lockReason = () =>
      this.applying
        ? "Wait until the changes have been applied."
        : this.#holds > 0
          ? "Wait until the profile switch, import or reset has finished."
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
    const results = await Promise.allSettled(
      this.#items.map((s) => s.discard()),
    )
    const failed = results.find((r) => r.status === "rejected")
    if (failed) throw (failed as PromiseRejectedResult).reason
  }

  /** Everything is being reloaded from the keyboard (e.g. factory reset). */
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
