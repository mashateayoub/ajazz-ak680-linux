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

import {
  encodeAdvancedKey,
  type AdvancedKey,
  type AdvancedKeys,
} from "$lib/ajazz/advanced"
import type { KeyTravel } from "$lib/ajazz/device"
import type { VendorEvent } from "$lib/ajazz/events"
import { decodeMacro, encodeMacro, type Macro } from "$lib/ajazz/macros"
import * as P from "$lib/ajazz/protocol"
import { LAYER_FN, type FnContext, type Keyboard } from "."
import { knownKeyboards, type KeyboardMetadata } from "./metadata"

const defaultTravel = (): KeyTravel => ({
  actuation: 200,
  release: 200,
  rtPress: 50,
  rtRelease: 50,
  deadZone: 30,
  mode: P.KeyMode.NORMAL,
})

/** In-memory AK680 MAX, for trying the app without a keyboard. */
export class DemoKeyboard implements Keyboard {
  readonly id = "ajazz-demo"
  readonly demo = true
  readonly wireless = true
  online = $state(true)
  readonly pushesEvents = true
  #listeners: ((e: VendorEvent) => void)[] = []
  #reports: ReturnType<typeof setInterval> | undefined
  readonly firmwareVersion = 0
  readonly metadata: KeyboardMetadata

  #profile = 0
  #keymaps: P.Keycode[][]
  #fnLayers = {
    win: new Array<P.Keycode>(P.MATRIX_SIZE).fill(P.KC_NONE),
    mac: new Array<P.Keycode>(P.MATRIX_SIZE).fill(P.KC_NONE),
  }
  #fnLayer(os: P.FnOs) {
    return this.#fnLayers[os === "win" ? "win" : "mac"]
  }
  #travel: KeyTravel[][]
  #advanced: AdvancedKeys[]
  #mode: P.MagnetismMode = {
    preset: "custom",
    keyboardDisabled: false,
    gamepadEnabled: false,
  }
  /** plain colours, with the letters of the first one in another */
  #pictures: P.Picture[] = [...Array(P.NUM_PICTURES)].map((_, n) =>
    Array.from({ length: P.PICTURE_KEYS }, (_, i): P.Rgb =>
      n === 0 && [8, 9, 14, 15, 21].includes(i)
        ? [255, 96, 0]
        : n === 0
          ? [0, 96, 255]
          : [0, 0, 0],
    ),
  )
  #lighting: P.Lighting[] = [...Array(P.NUM_PROFILES)].map(() => ({
    mode: 1,
    brightness: 3,
    speed: 2,
    option: 0,
    rainbow: true,
    rgb: [255, 0, 0],
  }))
  #sleep: P.SleepTimes = {
    bluetooth: 120,
    wireless: 120,
    bluetoothDeep: 1680,
    wirelessDeep: 1680,
  }
  #options: P.KeyboardOptions = {
    os: "win",
    fnIndex: 0,
    antiTouch: false,
    rtStability: 0,
  }

  constructor(metadata = knownKeyboards[0]) {
    if (!metadata) throw new Error("No keyboard description was built in.")
    this.metadata = metadata
    this.#keymaps = [...Array(P.NUM_PROFILES)].map(() => [
      ...metadata.defaultMatrix,
    ])
    this.#travel = [...Array(P.NUM_PROFILES)].map(() =>
      [...Array(P.MATRIX_SIZE)].map(defaultTravel),
    )
    this.#advanced = this.#normalKeys()
    // something to look at: A and D as a Snap Tap pair on profile 1
    this.#setAdvanced(0, 9, { type: "snap", partner: 21 })
    this.#setAdvanced(0, 21, { type: "snap", partner: 9 })
  }

  #normalKeys = () =>
    [...Array(P.NUM_PROFILES)].map(
      () => new Array(P.MATRIX_SIZE).fill(null) as AdvancedKeys,
    )

  #setAdvanced(profile: number, key: number, next: AdvancedKey | null) {
    const t = this.#travel[profile][key]
    const { mode, keycodes } = encodeAdvancedKey(
      next,
      t.mode,
      this.metadata.defaultMatrix[key],
    )
    t.mode = mode | (t.mode & P.RAPID_TRIGGER)
    if (keycodes) this.#keymaps[profile][key] = keycodes[0]
    this.#advanced[profile][key] = next && { ...next }
  }

  async disconnect() {
    await this.setTravelReports(false)
  }
  async forget() {
    await this.setTravelReports(false)
  }

  onEvent(listener: (e: VendorEvent) => void) {
    this.#listeners = [...this.#listeners, listener]
    return () => {
      this.#listeners = this.#listeners.filter((f) => f !== listener)
    }
  }
  async setTravelReports(on: boolean) {
    clearInterval(this.#reports)
    this.#reports = undefined
    if (!on) return
    let last = new Array<number>(P.MATRIX_SIZE).fill(0)
    this.#reports = setInterval(() => {
      const now = this.#depths()
      now.forEach((travel, key) => {
        if (travel !== last[key])
          for (const f of this.#listeners) f({ type: "travel", key, travel })
      })
      last = now
    }, 8)
  }

  async factoryReset() {
    this.#keymaps = this.#keymaps.map(() => [...this.metadata.defaultMatrix])
    this.#travel = this.#travel.map(() =>
      [...Array(P.MATRIX_SIZE)].map(defaultTravel),
    )
    this.#advanced = this.#normalKeys()
  }

  async getProfile() {
    return this.#profile
  }
  async setProfile(profile: number) {
    this.#profile = profile
  }
  async getBattery() {
    return { level: 80 }
  }

  async getKeymap({ profile }: { profile: number }) {
    return [[...this.#keymaps[profile]], [...this.#fnLayer(this.#options.os)]]
  }
  async getBaseLayer(profile: number) {
    return [...this.#keymaps[profile]]
  }
  async getFnLayer({ os }: FnContext) {
    return [...this.#fnLayer(os)]
  }
  async setFnKey({ os }: FnContext, key: number, keycode: P.Keycode) {
    this.#fnLayer(os)[key] = keycode
  }
  async setKey(p: {
    profile: number
    layer: number
    key: number
    keycode: P.Keycode
  }) {
    if (p.layer === LAYER_FN) this.#fnLayer(this.#options.os)[p.key] = p.keycode
    else this.#keymaps[p.profile][p.key] = p.keycode
  }

  async getTravel() {
    return this.#travel[this.#profile].map((t) => ({ ...t }))
  }
  #ensure(profile?: number) {
    if (profile !== undefined && profile !== this.#profile) {
      throw new Error("the keyboard switched profile; nothing was written")
    }
  }
  async setTravel({
    keys,
    patch,
    profile,
  }: {
    keys: number[]
    patch: Partial<Omit<KeyTravel, "mode">>
    profile?: number
  }) {
    this.#ensure(profile)
    for (const k of keys) Object.assign(this.#travel[this.#profile][k], patch)
  }
  async setRapidTrigger({
    keys,
    enabled,
    profile,
  }: {
    keys: number[]
    enabled: boolean
    profile?: number
  }) {
    this.#ensure(profile)
    for (const k of keys) {
      const t = this.#travel[this.#profile][k]
      t.mode = enabled
        ? t.mode | P.RAPID_TRIGGER
        : t.mode & ~P.RAPID_TRIGGER & 0xff
    }
  }
  async restoreTravel(travel: KeyTravel[], profile?: number) {
    this.#ensure(profile)
    this.#travel[this.#profile] = travel.map((t) => ({ ...t }))
  }
  async getAdvancedKeys(profile: number) {
    this.#ensure(profile)
    return this.#advanced[profile].map((a) => a && { ...a })
  }
  async setAdvancedKeys(
    profile: number,
    changes: { key: number; next: AdvancedKey | null }[],
  ) {
    this.#ensure(profile)
    for (const { key, next } of changes) {
      // like the keyboard's: the other half of a broken up pair goes too
      const was = this.#advanced[profile][key]
      if (was?.type === "snap" && !changes.some((c) => c.key === was.partner)) {
        const other = this.#advanced[profile][was.partner]
        if (other?.type === "snap" && other.partner === key)
          this.#setAdvanced(profile, was.partner, null)
      }
      this.#setAdvanced(profile, key, next)
    }
  }
  async getMagnetismMode() {
    return { ...this.#mode }
  }
  async setMagnetismMode(mode: P.MagnetismMode, profile?: number) {
    this.#ensure(profile)
    this.#mode = { ...mode }
  }
  /** A strafing player: W held with Rapid Trigger jitter, A/D tapped in turn. */
  #depths() {
    const t = performance.now() / 1000
    const tap = (phase: number) => {
      const p = (t + phase) % 1.4
      return p < 0.5
        ? Math.round(330 * Math.sin((Math.PI * p) / 0.5) ** 0.7)
        : 0
    }
    const out = new Array<number>(P.MATRIX_SIZE).fill(0)
    out[14] = Math.round(250 + 60 * Math.sin(t * 5) + 25 * Math.sin(t * 13)) // W
    out[9] = tap(0) // A
    out[21] = tap(0.7) // D
    return out
  }
  async liveTravel() {
    await new Promise((r) => setTimeout(r, 40))
    return this.#depths()
  }
  async getSwitchTypes() {
    return new Array<number>(P.MATRIX_SIZE).fill(2)
  }
  async calibrateRest() {}
  async calibrateTravel() {}

  /** as the keyboard stores them */
  #macros: Record<number, Uint8Array> = {
    // "gg", the kind of thing macros are for
    0: encodeMacro({
      repeat: 1,
      events: [true, false, true, false].map((down) => ({
        type: "key",
        usage: 10,
        down,
        delay: 20,
      })),
    }),
  }
  async getMacro(index: number) {
    const buffer = this.#macros[index]
    // with the end mark
    return buffer ? decodeMacro(P.concat([buffer, new Uint8Array(4)])) : null
  }
  async setMacro(index: number, macro: Macro | null) {
    if (macro) this.#macros[index] = encodeMacro(macro)
    else delete this.#macros[index]
  }

  async getPicture(index: number) {
    return this.#pictures[index].map((c) => [...c] as P.Rgb)
  }
  async setPicture(index: number, picture: P.Picture) {
    this.#pictures[index] = picture.map((c) => [...c] as P.Rgb)
  }

  async getLighting() {
    return {
      ...this.#lighting[this.#profile],
      rgb: [...this.#lighting[this.#profile].rgb] as P.Lighting["rgb"],
    }
  }
  async setLighting(lighting: P.Lighting, profile?: number) {
    this.#ensure(profile)
    this.#lighting[this.#profile] = { ...lighting }
  }
  async getSleepTimes() {
    return { ...this.#sleep }
  }
  async setSleepTimes(times: P.SleepTimes) {
    this.#sleep = { ...times }
  }
  async getKeyboardOptions() {
    return { ...this.#options }
  }
  async setKeyboardOptions(options: P.KeyboardOptions) {
    this.#options = { ...options }
  }
}
