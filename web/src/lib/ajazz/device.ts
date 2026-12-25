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
  baseMode,
  decodeAdvancedKey,
  encodeAdvancedKey,
  type AdvancedKey,
  type AdvancedKeys,
} from "./advanced"
import {
  DongleLink,
  sleep,
  type DongleStatus,
  type Link,
  type SerialLink,
} from "./link"
import {
  decodeMacro,
  encodeMacro,
  MACRO_MAX_BYTES,
  MACRO_SLOTS,
  macroIsComplete,
  type Macro,
} from "./macros"
import * as P from "./protocol"

/** Per-key magnetic switch settings, travel values in 0.01 mm. */
export type KeyTravel = {
  actuation: number
  release: number
  rtPress: number
  rtRelease: number
  deadZone: number
  /** raw key-mode byte: KeyMode | RAPID_TRIGGER */
  mode: number
}

export const TRAVEL_SUBS = {
  actuation: P.Sub.ACTUATION,
  release: P.Sub.RELEASE,
  rtPress: P.Sub.RT_PRESS,
  rtRelease: P.Sub.RT_RELEASE,
  deadZone: P.Sub.DEAD_ZONE,
  mode: P.Sub.KEY_MODE,
} as const satisfies Record<keyof KeyTravel, number>

/** The keyboard is busy for 200 ms and more after a write. */
const STALE_RETRIES = 10
const STALE_WAIT = 30
/** Replies without a header: confirms that the zeros are what is stored. */
const EMPTY_RETRIES = 2
const EMPTY_WAIT = 5

/** Battery from one dongle status; `last` is the last fresh level, if any. */
export function batteryFromStatus(
  s: DongleStatus,
  last: number | null,
): P.Battery | null {
  if (s.keyboardOnline && s.keyboardBattery > 0)
    return { level: Math.min(100, s.keyboardBattery) }
  return last === null ? null : { level: last, stale: true }
}

/**
 * High-level AK680 MAX API. All reads/writes go through one serial link, so
 * the UI may call methods concurrently.
 */
export class AjazzDevice {
  constructor(readonly link: SerialLink) {}

  /**
   * A write was sent and no reply since has shown that it is done. Only used
   * while holding the link, so it follows the order of the traffic.
   */
  #writing = false

  /** Send a query; `link` is the batch's link when called within one. */
  private q(p: P.Packet, link?: Link): Promise<Uint8Array> {
    return link ? this.query(p, link) : this.link.batch((l) => this.query(p, l))
  }

  private w(p: P.Packet, link?: Link): Promise<void> {
    return link ? this.write(p, link) : this.link.batch((l) => this.write(p, l))
  }

  private async query(p: P.Packet, link: Link): Promise<Uint8Array> {
    // Until a write is done, reads return its acknowledgement or the values
    // before it. The profile is answered only afterwards: wait for that.
    const profile = p.msg[0] === P.CMD.GET_PROFILE
    if (this.#writing && !profile) await this.query(P.getProfile(), link)
    let r = await link.query(p.msg, p.checksum, p.delay)
    // Now and then a read is answered with zeros only (seen as lighting "Off"
    // after a colour change), or picks up the acknowledgement of a write: ask
    // again. Bounded, and the last reply is used if it never changes. Without
    // a header zeros can be the real values, so fewer tries have to do.
    const tries = p.echo ? STALE_RETRIES : p.live ? 0 : EMPTY_RETRIES
    for (let i = 0; i < tries && P.isStaleReply(p, r); i++) {
      await sleep(p.echo ? STALE_WAIT : EMPTY_WAIT)
      r = await link.query(p.msg, p.checksum, p.delay)
    }
    if (profile && !P.isStaleReply(p, r)) this.#writing = false
    return r
  }

  private write(p: P.Packet, link: Link) {
    this.#writing = true
    return link.write(p.msg, p.checksum, p.delay)
  }

  async deviceId() {
    return this.link.batch(async (l) => {
      // [0xFE, 0x40] goes to the dongle itself before the relayed id query
      // (driver read_dongle_id / vendor 0x56d900); on a cable it is sent as is.
      const prep = P.prepare()
      await l.control(prep.msg, prep.checksum)
      return P.decodeDeviceId(await this.q(P.getDeviceId(), l))
    })
  }

  async firmwareVersion() {
    return P.decodeFirmwareVersion(await this.q(P.getFirmwareVersion()))
  }

  private lastBattery: number | null = null

  /**
   * Battery % from the dongle status, or null on a cable or before the first
   * real reading. While the keyboard sleeps (or has not woken up yet) the
   * dongle answers 0: keep the last known level and mark it stale.
   */
  async battery(): Promise<P.Battery | null> {
    return this.link.batch(async (l) => {
      if (!(l instanceof DongleLink)) return null
      const b = batteryFromStatus(await l.readStatus(), this.lastBattery)
      if (b && !b.stale) this.lastBattery = b.level
      return b
    })
  }

  async profile() {
    return P.decodeProfile(await this.q(P.getProfile()))
  }

  async setProfile(profile: number) {
    if (!(profile >= 0 && profile < P.NUM_PROFILES))
      throw new RangeError("profile")
    await this.w(P.setProfile(profile))
  }

  async factoryReset() {
    await this.w(P.factoryReset())
  }

  // ---- keymap -------------------------------------------------------------------

  /** Read `indices` (default: every matrix slot) of a layer, one key per request. */
  async keymap(
    profile: number,
    subLayer = 0,
    indices: number[] = [...Array(P.MATRIX_SIZE).keys()],
  ): Promise<P.Keycode[]> {
    return this.link.batch(async (l) => {
      const out = new Array<P.Keycode>(P.MATRIX_SIZE).fill(P.KC_NONE)
      for (const i of indices)
        out[i] = P.decodeKeyReply(
          await this.q(P.getKeymapKey(profile, subLayer, i), l),
        )
      return out
    })
  }

  async setKey(
    profile: number,
    subLayer: number,
    index: number,
    keycode: P.Keycode,
  ) {
    await this.w(P.setKey(profile, subLayer, index, keycode))
  }

  async fnLayer(
    os: P.FnOs,
    fnIndex: number,
    indices: number[] = [...Array(P.MATRIX_SIZE).keys()],
  ): Promise<P.Keycode[]> {
    return this.link.batch(async (l) => {
      const out = new Array<P.Keycode>(P.MATRIX_SIZE).fill(P.KC_NONE)
      for (const i of indices)
        out[i] = P.decodeKeyReply(await this.q(P.getFnKey(os, fnIndex, i), l))
      return out
    })
  }

  /**
   * Set an Fn-layer key only if the keyboard is still in the OS mode / Fn
   * index the caller read the layer for (checked in the same transaction).
   */
  async setFnKeyChecked(
    expected: { os: P.FnOs; fnIndex: number },
    index: number,
    keycode: P.Keycode,
  ) {
    await this.link.batch(async (l) => {
      const o = P.decodeKeyboardOptions(await this.q(P.getKeyboardOptions(), l))
      if (o.os !== expected.os || o.fnIndex !== expected.fnIndex) {
        throw new Error(
          "The keyboard's OS mode changed; the Fn layer is being reloaded, nothing was written.",
        )
      }
      await this.w(P.setFnKey(o.os, o.fnIndex, index, keycode), l)
    })
  }

  async setFnKey(
    os: P.FnOs,
    fnIndex: number,
    index: number,
    keycode: P.Keycode,
  ) {
    await this.w(P.setFnKey(os, fnIndex, index, keycode))
  }

  // ---- magnetism --------------------------------------------------------------------

  private async readArray(sub: number, l: Link) {
    const { readPages } = P.arrayGeometry(sub)
    const pages: Uint8Array[] = []
    for (let p = 0; p < readPages; p++)
      pages.push(await this.q(P.getArrayPage(sub, p), l))
    return P.decodeArray(sub, pages)
  }

  async array(sub: number): Promise<number[]> {
    return this.link.batch((l) => this.readArray(sub, l))
  }

  /** Write a full 128-value array, sending only the pages that hold `changed`. */
  async setArray(sub: number, values: number[], changed?: number[]) {
    const pages = changed ? P.pagesFor(sub, changed) : undefined
    const packets = P.setArrayPages(sub, values, pages)
    await this.link.batch(async (l) => {
      for (const p of packets) await this.w(p, l)
    })
  }

  /**
   * Inside a batch: fail if the keyboard's active profile isn't `expected`.
   * Travel, preset and lighting writes always hit the active profile, so the
   * check must share the batch with the writes.
   */
  private async ensureProfile(l: Link, expected?: number) {
    if (expected === undefined) return
    const active = P.decodeProfile(await this.q(P.getProfile(), l))
    if (active !== expected) {
      throw new Error(
        `the keyboard switched to profile ${active + 1}; nothing was written`,
      )
    }
  }

  /**
   * Set `value` for the keys in `indices`: read the array fresh, change those
   * keys, write back only the pages that differ (one uninterrupted batch, so
   * every other key keeps its current setting).
   */
  async patchArray(
    sub: number,
    indices: number[],
    value: number | ((current: number) => number),
    expectedProfile?: number,
  ) {
    const f = typeof value === "function" ? value : () => value
    await this.link.batch(async (l) => {
      await this.ensureProfile(l, expectedProfile)
      const current = await this.readArray(sub, l)
      const next = current.map((v, i) => (indices.includes(i) ? f(v) : v))
      const changed = indices.filter((i) => current[i] !== next[i])
      if (changed.length === 0) return
      for (const p of P.setArrayPages(sub, next, P.pagesFor(sub, changed)))
        await this.w(p, l)
    })
  }

  /** Read every per-key travel setting of the active profile. */
  async travel(): Promise<KeyTravel[]> {
    const cols = {} as Record<keyof KeyTravel, number[]>
    for (const [k, sub] of Object.entries(TRAVEL_SUBS)) {
      cols[k as keyof KeyTravel] = await this.array(sub)
    }
    return Array.from({ length: P.MATRIX_SIZE }, (_, i) => ({
      actuation: cols.actuation[i],
      release: cols.release[i],
      rtPress: cols.rtPress[i],
      rtRelease: cols.rtRelease[i],
      deadZone: cols.deadZone[i],
      mode: cols.mode[i],
    }))
  }

  /** Apply `patch` to the keys in `indices`; other keys and settings are untouched. */
  async setTravel(
    indices: number[],
    patch: Partial<KeyTravel>,
    expectedProfile?: number,
  ) {
    for (const [k, v] of Object.entries(patch) as [keyof KeyTravel, number][]) {
      if (v === undefined) continue
      await this.patchArray(TRAVEL_SUBS[k], indices, v, expectedProfile)
    }
  }

  /**
   * Make every key's travel settings equal `next` (e.g. an imported profile),
   * writing only the arrays and pages that differ.
   */
  async restoreTravel(next: KeyTravel[], expectedProfile?: number) {
    if (next.length !== P.MATRIX_SIZE)
      throw new RangeError("need one entry per matrix slot")
    for (const [k, sub] of Object.entries(TRAVEL_SUBS) as [
      keyof KeyTravel,
      number,
    ][]) {
      await this.link.batch(async (l) => {
        // travel writes go to the active profile: check it inside the batch,
        // so nothing can switch it between the check and the writes
        await this.ensureProfile(l, expectedProfile)
        const current = await this.readArray(sub, l)
        const values = next.map((t) => t[k])
        const changed = values.flatMap((v, i) => (v !== current[i] ? [i] : []))
        if (changed.length === 0) return
        for (const p of P.setArrayPages(sub, values, P.pagesFor(sub, changed)))
          await this.w(p, l)
      })
    }
  }

  /** Toggle Rapid Trigger (bit 7 of the key mode), keeping each key's mode. */
  async setRapidTrigger(
    indices: number[],
    on: boolean,
    expectedProfile?: number,
  ) {
    await this.patchArray(
      P.Sub.KEY_MODE,
      indices,
      (m) => (on ? m | P.RAPID_TRIGGER : m & ~P.RAPID_TRIGGER & 0xff),
      expectedProfile,
    )
  }

  async keyParam(sub: number, index: number) {
    return this.q(P.getKeyParam(sub, index))
  }

  async setKeyParam(sub: number, index: number, data: number[]) {
    await this.w(P.setKeyParam(sub, index, data))
  }

  // ---- advanced keys ------------------------------------------------------------

  /** Advanced modes of `keys` on `profile`, which must be the active one. */
  async advancedKeys(profile: number, keys: number[]): Promise<AdvancedKeys> {
    return this.link.batch(async (l) => {
      // modes and parameters are the active profile's, keycodes are not
      await this.ensureProfile(l, profile)
      const modes = await this.readArray(P.Sub.KEY_MODE, l)
      const out: AdvancedKeys = new Array(P.MATRIX_SIZE).fill(null)
      let starts: number[] | undefined
      for (const key of keys)
        out[key] = await decodeAdvancedKey(modes[key], {
          keycode: async (subLayer) =>
            P.decodeKeyReply(
              await this.q(P.getKeymapKey(profile, subLayer, key), l),
            ),
          param: (sub) => this.q(P.getKeyParam(sub, key), l),
          start: async () =>
            (starts ??= await this.readArray(P.Sub.DKS_START, l))[key],
        })
      await this.ensureProfile(l, profile)
      return out
    })
  }

  /**
   * Change the advanced mode of some keys (null = back to normal). As in the
   * official app: keycodes and parameters first, the modes last, and the
   * other half of a snap pair that is broken up goes back to normal too.
   * Rapid Trigger stays as it is.
   */
  async setAdvancedKeys(
    profile: number,
    changes: { key: number; next: AdvancedKey | null }[],
    defaultMatrix: P.Keycode[],
  ) {
    if (changes.length === 0) return
    await this.link.batch(async (l) => {
      await this.ensureProfile(l, profile)
      const modes = await this.readArray(P.Sub.KEY_MODE, l)
      const all = [...changes]
      const partnerOf = async (key: number) =>
        (await this.q(P.getKeyParam(P.Sub.SNAP_PARTNER, key), l))[0]
      const isSnap = (key: number) =>
        key < P.MATRIX_SIZE && baseMode(modes[key]) === P.KeyMode.SNAP
      for (const { key } of changes) {
        if (!isSnap(key)) continue
        const partner = await partnerOf(key)
        if (all.some((c) => c.key === partner) || !isSnap(partner)) continue
        if ((await partnerOf(partner)) === key)
          all.push({ key: partner, next: null })
      }
      // encode everything first, so a bad value stops before any write
      const encoded = all.map(({ key, next }) => ({
        key,
        ...encodeAdvancedKey(next, modes[key], defaultMatrix[key]),
      }))
      for (const { key, keycodes, params } of encoded) {
        for (const [subLayer, keycode] of (keycodes ?? []).entries())
          await this.w(P.setKey(profile, subLayer, key, keycode), l)
        for (const [sub, data] of params)
          await this.w(P.setKeyParam(sub, key, data), l)
      }
      const dks = encoded.filter((e) => e.start !== undefined)
      if (dks.length > 0) {
        // the official app sends this one key at a time as well, but the
        // AK680 MAX only stores it as an array
        const starts = await this.readArray(P.Sub.DKS_START, l)
        for (const { key, start } of dks) starts[key] = start!
        const pages = P.pagesFor(
          P.Sub.DKS_START,
          dks.map((e) => e.key),
        )
        for (const p of P.setArrayPages(P.Sub.DKS_START, starts, pages))
          await this.w(p, l)
      }
      const next = [...modes]
      for (const { key, mode } of encoded)
        next[key] = mode | (modes[key] & P.RAPID_TRIGGER)
      const changed = encoded
        .map((e) => e.key)
        .filter((k) => next[k] !== modes[k])
      if (changed.length === 0) return
      for (const p of P.setArrayPages(
        P.Sub.KEY_MODE,
        next,
        P.pagesFor(P.Sub.KEY_MODE, changed),
      ))
        await this.w(p, l)
    })
  }

  async magnetismMode() {
    return P.decodeMagnetismMode(await this.q(P.getMagnetismMode()))
  }

  async setMagnetismMode(m: P.MagnetismMode, expectedProfile?: number) {
    await this.link.batch(async (l) => {
      await this.ensureProfile(l, expectedProfile)
      await this.w(P.setMagnetismMode(m), l)
    })
  }

  /** Live key travel (0.01 mm) for every matrix slot. */
  async liveTravel() {
    return this.array(P.Sub.LIVE_TRAVEL)
  }

  /** Switch type of every matrix slot, see `SWITCH_TYPES`. */
  async switchTypes() {
    return this.array(P.Sub.SWITCH_TYPE)
  }

  /** Have the keyboard push every travel change as a vendor event. */
  async setTravelReports(on: boolean) {
    await this.w(P.travelReports(on))
  }

  async calibrateRest(on: boolean) {
    await this.w(P.calibrateRest(on))
  }

  async calibrateTravel(on: boolean) {
    await this.w(P.calibrateTravel(on))
  }

  // ---- lighting and settings --------------------------------------------------------

  async lighting() {
    return P.decodeLighting(await this.q(P.getLighting()))
  }

  async setLighting(lighting: P.Lighting, expectedProfile?: number) {
    await this.link.batch(async (l) => {
      await this.ensureProfile(l, expectedProfile)
      await this.w(P.setLighting(lighting), l)
    })
  }

  async sleepTimes() {
    return P.decodeSleepTimes(await this.q(P.getSleepTimes()))
  }

  async setSleepTimes(s: P.SleepTimes) {
    await this.w(P.setSleepTimes(s))
  }

  async keyboardOptions() {
    return P.decodeKeyboardOptions(await this.q(P.getKeyboardOptions()))
  }

  async setKeyboardOptions(o: P.KeyboardOptions) {
    await this.w(P.setKeyboardOptions(o))
  }

  // ---- macros -------------------------------------------------------------------

  /** Macro in slot `index`, null if it is empty. */
  async macro(index: number): Promise<Macro | null> {
    return this.link.batch(async (l) => {
      let buffer: Uint8Array = new Uint8Array()
      for (let p = 0; p < P.MACRO_READ_PAGES; p++) {
        buffer = P.concat([buffer, await this.q(P.getMacroPage(index, p), l)])
        if (macroIsComplete(buffer)) break
      }
      return decodeMacro(buffer)
    })
  }

  async setMacro(index: number, macro: Macro | null) {
    if (!(index >= 0 && index < MACRO_SLOTS)) throw new RangeError("macro slot")
    const buffer = macro ? encodeMacro(macro) : new Uint8Array(2)
    if (buffer.length > MACRO_MAX_BYTES)
      throw new RangeError("the macro is too long")
    await this.link.batch(async (l) => {
      for (const p of P.setMacroPages(index, buffer)) await this.w(p, l)
    })
  }

  // ---- custom pictures -----------------------------------------------------------

  async picture(index: number): Promise<P.Picture> {
    return this.link.batch(async (l) => {
      const pages: Uint8Array[] = []
      for (let p = 0; p < P.PICTURE_READ_PAGES; p++)
        pages.push(await this.q(P.getPicturePage(index, p), l))
      return P.decodePicture(pages)
    })
  }

  async setPicture(index: number, colors: P.Picture) {
    if (!(index >= 0 && index < P.NUM_PICTURES)) throw new RangeError("picture")
    const packets = P.setPicturePages(index, colors)
    await this.link.batch(async (l) => {
      for (const p of packets) await this.w(p, l)
    })
  }
}
