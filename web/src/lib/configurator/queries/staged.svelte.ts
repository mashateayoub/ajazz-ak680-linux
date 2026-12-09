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

const sameValue = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b)

export type StagedOptions<T> = {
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
  /** Set by PendingChanges: no new edits while a write is running. */
  locked = () => false

  constructor(
    readonly resource: ResourceReturn<T>,
    readonly options: StagedOptions<T>,
  ) {}

  get dirty() {
    return this.base !== undefined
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
    if (current === undefined || this.locked()) return false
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
   * Write the pending edit. Whatever happens, the resource is reloaded from
   * the keyboard afterwards, so it shows what was really written.
   */
  async apply() {
    const { base } = this
    const next = this.resource.current
    if (base === undefined || next === undefined) return
    try {
      await this.options.write(base, next)
      this.base = undefined
      this.options.after?.()
    } finally {
      this.base = undefined
      await this.resource.refetch()
    }
  }
}

/** All staged settings, in the order they are written. */
export class PendingChanges {
  #items: Staged<never>[] = []
  applying = $state(false)

  register<T>(staged: Staged<T>) {
    this.#items.push(staged as unknown as Staged<never>)
    staged.locked = () => this.applying
    return staged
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
   * pending.
   */
  async apply() {
    if (this.applying) return
    this.applying = true
    try {
      for (const s of this.#items) if (s.dirty) await s.apply()
    } finally {
      this.applying = false
    }
  }

  discard() {
    for (const s of this.#items) s.discard()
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
