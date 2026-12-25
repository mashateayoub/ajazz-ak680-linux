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

import type { AdvancedKey, AdvancedKeys } from "$lib/ajazz/advanced"
import type { KeyTravel } from "$lib/ajazz/device"
import type { VendorEvent } from "$lib/ajazz/events"
import type { Macro } from "$lib/ajazz/macros"
import type {
  Battery,
  FnOs,
  KeyboardOptions,
  Keycode,
  Lighting,
  MagnetismMode,
  Picture,
  SleepTimes,
} from "$lib/ajazz/protocol"
import { Context } from "runed"
import type { KeyboardMetadata } from "./metadata"

/** Remap layers: the profile's normal layer, and the (global) Fn layer. */
export const LAYER_BASE = 0
export const LAYER_FN = 1

/** Which Fn layer: it depends on the keyboard's OS mode and Fn index. */
export type FnContext = { os: FnOs; fnIndex: number }

export type KeyboardState = {
  id: string
  metadata: KeyboardMetadata
  demo: boolean
  wireless: boolean
  firmwareVersion: number
  /**
   * The keyboard answers (false: asleep, off or out of range behind the
   * dongle). Reactive.
   */
  online: boolean
  /**
   * `onEvent` can deliver something: the browser may read the keyboard's
   * event interface (a permission given to an older version may lack it).
   */
  readonly pushesEvents: boolean
}

export type KeyboardAction = {
  /** Close the device; the app returns to the connection screen. */
  disconnect(): Promise<void>
  forget(): Promise<void>
  factoryReset(): Promise<void>

  /** Active profile on the keyboard (travel and lighting follow it). */
  getProfile(): Promise<number>
  setProfile(profile: number): Promise<void>
  getBattery(): Promise<Battery | null>

  /** [base layer of `profile`, Fn layer], one keycode per matrix slot. */
  /**
   * [base layer of `profile`, Fn layer], one keycode per matrix slot. The Fn
   * layer is the one of `fn` (OS mode and Fn index); default: the current one.
   * With `keys`, only those are read (the others may hold anything).
   */
  getKeymap(params: {
    profile: number
    fn?: FnContext
    keys?: number[]
  }): Promise<Keycode[][]>
  /** For the Fn layer, `fn` must match the keyboard's current OS mode. */
  setKey(params: {
    profile: number
    layer: number
    key: number
    keycode: Keycode
    fn?: FnContext
  }): Promise<void>

  /*
   * One layer at a time, whatever the keyboard is set to at the moment (backup
   * and restore). `getKeymap` and `setKey` are for editing.
   */
  getBaseLayer(profile: number): Promise<Keycode[]>
  getFnLayer(fn: FnContext): Promise<Keycode[]>
  setFnKey(fn: FnContext, key: number, keycode: Keycode): Promise<void>

  /** Per-key travel settings of the active profile (0.01 mm units). */
  getTravel(): Promise<KeyTravel[]>
  /*
   * Travel, preset and lighting writes go to the keyboard's active profile.
   * `profile` (the one shown in the app) is checked first, in the same
   * transaction; the write fails without changing anything if it differs.
   */
  /** Set travel values (not `mode`) for `keys`. */
  setTravel(params: {
    keys: number[]
    patch: Partial<Omit<KeyTravel, "mode">>
    profile?: number
  }): Promise<void>
  setRapidTrigger(params: {
    keys: number[]
    enabled: boolean
    profile?: number
  }): Promise<void>
  /** Replace all per-key travel settings (profile import). */
  restoreTravel(travel: KeyTravel[], profile?: number): Promise<void>
  /**
   * Snap Tap, mod-tap and toggle keys. `profile` must be the active one, or
   * nothing is read or written.
   */
  getAdvancedKeys(profile: number): Promise<AdvancedKeys>
  /** null = a normal key again; keys not listed keep what they have. */
  setAdvancedKeys(
    profile: number,
    changes: { key: number; next: AdvancedKey | null }[],
  ): Promise<void>
  getMagnetismMode(): Promise<MagnetismMode>
  setMagnetismMode(mode: MagnetismMode, profile?: number): Promise<void>
  /** Live key travel (0.01 mm) per matrix slot. */
  liveTravel(): Promise<number[]>
  /**
   * What the keyboard reports by itself: changes made with its own shortcuts,
   * and live travel while `setTravelReports(true)`. Returns the unsubscribe.
   */
  onEvent(listener: (event: VendorEvent) => void): () => void
  setTravelReports(on: boolean): Promise<void>
  /** Switch type per matrix slot (`SWITCH_TYPES`). */
  getSwitchTypes(): Promise<number[]>
  calibrateRest(on: boolean): Promise<void>
  calibrateTravel(on: boolean): Promise<void>

  /** Macro slots are shared by all profiles; null = empty. */
  getMacro(index: number): Promise<Macro | null>
  setMacro(index: number, macro: Macro | null): Promise<void>

  /** Custom pictures are shared by all profiles. */
  getPicture(index: number): Promise<Picture>
  setPicture(index: number, picture: Picture): Promise<void>

  getLighting(): Promise<Lighting>
  setLighting(lighting: Lighting, profile?: number): Promise<void>
  getSleepTimes(): Promise<SleepTimes>
  setSleepTimes(times: SleepTimes): Promise<void>
  getKeyboardOptions(): Promise<KeyboardOptions>
  setKeyboardOptions(options: KeyboardOptions): Promise<void>
}

export type Keyboard = KeyboardState & KeyboardAction

export const keyboardContext = new Context<Keyboard>("ajazz-keyboard")
