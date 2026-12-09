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
    const reason = this.lockReason()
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

  /** Show the keyboard's values again. */
  discard() {
    if (this.base !== undefined) this.resource.mutate(this.base)
    this.base = undefined
  }

  /** Drop the pending edit without touching the resource (it is being reloaded). */
  forget() {
    this.base = undefined
  }

  /**
   * Write the pending edit, then reload the resource so it shows what is
   * really on the keyboard. If that read fails the keyboard's value is
   * unknown: the edit stays pending (and on screen) so it can be applied
   * again. Returns the number of changes written.
   */
  async apply(): Promise<number> {
    const { base } = this
    const next = this.resource.current
    if (base === undefined || next === undefined) return 0
    const count = this.changes.length
    let wrote = false
    try {
      await this.options.write(base, next)
      wrote = true
    } finally {
      await this.resource.refetch()
      if (this.resource.error === undefined) this.base = undefined
    }
    if (wrote) this.options.after?.()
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
          ? "Wait until the import or reset has finished."
          : null
    return staged
  }

  find<T>(id: string): Staged<T> | undefined {
    return this.#items.find((s) => s.options.id === id) as Staged<T> | undefined
  }

  /** Run `fn` with staging blocked (it writes and reloads by itself). */
  async hold<T>(fn: () => Promise<T>): Promise<T> {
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
    if (this.applying) return { applied, total }
    this.applying = true
    try {
      for (const s of this.#items) if (s.dirty) applied += await s.apply()
    } finally {
      this.applying = false
    }
    return { applied, total }
  }

  discard() {
    for (const s of this.#items) s.discard()
  }

  /** Everything is being reloaded from the keyboard (e.g. factory reset). */
  forgetAll() {
    for (const s of this.#items) s.forget()
  }

  /** The active profile changed: its pending edits no longer apply. */
  forgetProfile(): boolean {
    let dropped = false
    for (const s of this.#items) {
      if (s.options.perProfile && s.dirty) {
        s.forget()
        dropped = true
      }
    }
    return dropped
  }
}

export const pendingChangesContext = new Context<PendingChanges>(
  "ajazz-pending-changes",
)
