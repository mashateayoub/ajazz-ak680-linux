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

import type { AdvancedKey } from "$lib/ajazz/advanced"
import { Checksum, frame } from "$lib/ajazz/checksum"
import { AjazzDevice, type KeyTravel } from "$lib/ajazz/device"
import {
  decodeVendorEvent,
  VENDOR_REPORT_ID,
  type VendorEvent,
} from "$lib/ajazz/events"
import { DongleLink, SerialLink, WebHidPort, WiredLink } from "$lib/ajazz/link"
import type { Macro } from "$lib/ajazz/macros"
import * as P from "$lib/ajazz/protocol"
import { LAYER_FN, type FnContext, type Keyboard } from "."
import {
  knownKeyboards,
  metadataForDeviceId,
  type KeyboardMetadata,
} from "./metadata"

/** Why a session ended: the device was pulled out, or closed by the app. */
export type CloseReason = "unplugged" | "closed"

const VENDOR_ID = 0x3151
/** How often an offline keyboard behind the dongle is looked for. */
const WATCH_INTERVAL = 1500
/** Vendor feature collection carrying the configuration protocol. */
const USAGE_PAGE = 0xffff
const USAGE = 0x02
/** Vendor input collection: what the keyboard reports by itself. */
const EVENT_USAGE = 0x01

const isConfigInterface = (d: HIDDevice) =>
  d.vendorId === VENDOR_ID &&
  d.collections.some((c) => c.usagePage === USAGE_PAGE && c.usage === USAGE)

/** The event interface of the same dongle or keyboard, if permitted. */
async function openEvents(config: HIDDevice) {
  try {
    const same = (await navigator.hid.getDevices()).filter(
      (d) => d.vendorId === config.vendorId && d.productId === config.productId,
    )
    const found = same.filter((d) =>
      d.collections.some(
        (c) => c.usagePage === USAGE_PAGE && c.usage === EVENT_USAGE,
      ),
    )
    // WebHID doesn't tell which interfaces belong together: with two equal
    // keyboards or dongles, go without rather than listen to the wrong one
    if (found.length !== 1 || same.filter(isConfigInterface).length > 1)
      return null
    const [events] = found
    if (!events.opened) await events.open()
    return events
  } catch {
    return null // only needed for live updates: go on without them
  }
}

const productIds = () => {
  const dongle = new Set(knownKeyboards.map((k) => k.productIds.dongle))
  const wired = new Set(knownKeyboards.flatMap((k) => k.productIds.wired))
  return { dongle, wired }
}

export class AjazzKeyboard implements Keyboard {
  readonly demo = false
  readonly wireless: boolean
  online = $state(true)
  #watch: ReturnType<typeof setInterval> | undefined

  constructor(
    readonly hid: HIDDevice,
    readonly device: AjazzDevice,
    readonly id: string,
    readonly metadata: KeyboardMetadata,
    readonly firmwareVersion: number,
    readonly events: HIDDevice | null = null,
  ) {
    this.wireless = device.link.wireless
    events?.addEventListener("inputreport", this.#onReport)
    window.addEventListener("pagehide", this.#stopReports)
  }

  get pushesEvents() {
    return this.events !== null
  }

  #listeners: ((e: VendorEvent) => void)[] = []
  /** Travel reports were asked for. */
  #reports = false

  #onReport = (e: HIDInputReportEvent) => {
    if (e.reportId !== VENDOR_REPORT_ID) return
    const { buffer, byteOffset, byteLength } = e.data
    const event = decodeVendorEvent(
      new Uint8Array(buffer, byteOffset, byteLength),
    )
    if (!event) return
    if (event.type === "travel" && !this.#reports) this.#stopStray()
    for (const f of this.#listeners) f(event)
  }

  #strayAt = -Infinity
  /** Left on by a page that ended without a chance to stop them. */
  #stopStray() {
    if (performance.now() - this.#strayAt < 2000) return
    this.#strayAt = performance.now()
    this.device.setTravelReports(false).catch(() => {})
  }

  onEvent(listener: (e: VendorEvent) => void) {
    this.#listeners = [...this.#listeners, listener]
    return () => {
      this.#listeners = this.#listeners.filter((f) => f !== listener)
    }
  }

  async setTravelReports(on: boolean) {
    if (!this.hid.opened || (!on && !this.#reports)) return
    this.#reports = on
    await this.device.setTravelReports(on)
  }

  /**
   * The page or the session is about to end: no time to wait for the queue
   * or for an answer, just send it.
   */
  #stopReports = () => {
    if (!this.#reports || !this.hid.opened) return
    this.#reports = false
    const { msg } = P.travelReports(false)
    return this.hid
      .sendFeatureReport(
        0,
        frame(msg, Checksum.BIT7) as Uint8Array<ArrayBuffer>,
      )
      .catch(() => {})
  }

  async #closeDevices() {
    await this.#stopReports()
    if (this.events?.opened) await this.events.close().catch(() => {})
    if (this.hid.opened) await this.hid.close()
  }

  /** Called once when the session ends (unplug or manual disconnect). */
  onClosed: ((reason: CloseReason) => void) | null = null

  /**
   * The dongle reported the keyboard offline: ask it again now and then (in
   * the transaction queue) so the app notices when it wakes up.
   */
  setOnline(online: boolean, dongle: DongleLink) {
    this.online = online
    clearInterval(this.#watch)
    this.#watch = undefined
    if (online || this.onClosed === null) return
    this.#watch = setInterval(() => {
      if (!this.hid.opened) return
      this.device.link.batch(() => dongle.readStatus()).catch(() => {})
    }, WATCH_INTERVAL)
  }

  #closed(reason: CloseReason) {
    this.events?.removeEventListener("inputreport", this.#onReport)
    window.removeEventListener("pagehide", this.#stopReports)
    clearInterval(this.#watch)
    this.#watch = undefined
    const cb = this.onClosed
    this.onClosed = null
    cb?.(reason)
  }

  async disconnect(reason: CloseReason = "closed") {
    try {
      await this.#closeDevices()
    } finally {
      this.#closed(reason)
    }
  }

  async forget(reason: CloseReason = "closed") {
    try {
      await this.#closeDevices()
      await this.events?.forget()
      await this.hid.forget()
    } finally {
      this.#closed(reason)
    }
  }

  factoryReset() {
    return this.device.factoryReset()
  }

  getProfile() {
    return this.device.profile()
  }

  setProfile(profile: number) {
    return this.device.setProfile(profile)
  }

  async getBattery() {
    return this.device.battery()
  }

  /** One request per key: read only the keys that exist on this keyboard. */
  get #keys() {
    return this.metadata.layout.keymap.flat().map(({ key }) => key)
  }

  getBaseLayer(profile: number) {
    return this.device.keymap(profile, 0, this.#keys)
  }

  getFnLayer({ os, fnIndex }: FnContext) {
    return this.device.fnLayer(os, fnIndex, this.#keys)
  }

  setFnKey({ os, fnIndex }: FnContext, key: number, keycode: P.Keycode) {
    return this.device.setFnKey(os, fnIndex, key, keycode)
  }

  async getKeymap(p: { profile: number; fn?: FnContext; keys?: number[] }) {
    const { profile, fn } = p
    const keys = p.keys ?? this.#keys
    const base = await this.device.keymap(profile, 0, keys)
    const ctx = fn ?? (await this.device.keyboardOptions())
    const fnLayer = await this.device.fnLayer(ctx.os, ctx.fnIndex, keys)
    return [base, fnLayer]
  }

  async setKey(p: {
    profile: number
    layer: number
    key: number
    keycode: P.Keycode
    fn?: FnContext
  }) {
    if (p.layer === LAYER_FN) {
      // The Fn layer belongs to the OS mode the keyboard is in (KBOPTION).
      const expected = p.fn ?? (await this.device.keyboardOptions())
      await this.device.setFnKeyChecked(expected, p.key, p.keycode)
    } else {
      await this.device.setKey(p.profile, 0, p.key, p.keycode)
    }
  }

  getTravel() {
    return this.device.travel()
  }

  setTravel({
    keys,
    patch,
    profile,
  }: {
    keys: number[]
    patch: Partial<Omit<KeyTravel, "mode">>
    profile?: number
  }) {
    return this.device.setTravel(keys, patch, profile)
  }

  setRapidTrigger({
    keys,
    enabled,
    profile,
  }: {
    keys: number[]
    enabled: boolean
    profile?: number
  }) {
    return this.device.setRapidTrigger(keys, enabled, profile)
  }

  restoreTravel(travel: KeyTravel[], profile?: number) {
    return this.device.restoreTravel(travel, profile)
  }

  getAdvancedKeys(profile: number) {
    return this.device.advancedKeys(profile, this.#keys)
  }

  setAdvancedKeys(
    profile: number,
    changes: { key: number; next: AdvancedKey | null }[],
  ) {
    return this.device.setAdvancedKeys(
      profile,
      changes,
      this.metadata.defaultMatrix,
    )
  }

  getMagnetismMode() {
    return this.device.magnetismMode()
  }

  setMagnetismMode(mode: P.MagnetismMode, profile?: number) {
    return this.device.setMagnetismMode(mode, profile)
  }

  liveTravel() {
    return this.device.liveTravel()
  }

  getSwitchTypes() {
    return this.device.switchTypes()
  }

  calibrateRest(on: boolean) {
    return this.device.calibrateRest(on)
  }

  calibrateTravel(on: boolean) {
    return this.device.calibrateTravel(on)
  }

  getMacro(index: number) {
    return this.device.macro(index)
  }

  setMacro(index: number, macro: Macro | null) {
    return this.device.setMacro(index, macro)
  }

  getPicture(index: number) {
    return this.device.picture(index)
  }

  setPicture(index: number, picture: P.Picture) {
    return this.device.setPicture(index, picture)
  }

  getLighting() {
    return this.device.lighting()
  }

  setLighting(lighting: P.Lighting, profile?: number) {
    return this.device.setLighting(lighting, profile)
  }

  getSleepTimes() {
    return this.device.sleepTimes()
  }

  setSleepTimes(times: P.SleepTimes) {
    return this.device.setSleepTimes(times)
  }

  getKeyboardOptions() {
    return this.device.keyboardOptions()
  }

  setKeyboardOptions(options: P.KeyboardOptions) {
    return this.device.setKeyboardOptions(options)
  }
}

/** How a device the browser reports would be used: by cable, dongle or not. */
export function connectionOf(d: HIDDevice): "wired" | "dongle" | null {
  if (!isConfigInterface(d)) return null
  const { dongle, wired } = productIds()
  if (wired.has(d.productId)) return "wired"
  if (dongle.has(d.productId)) return "dongle"
  return null
}

/** The browser's device picker, for keyboards on `kinds` (default: both). */
export async function requestKeyboards(
  kinds: ("wired" | "dongle")[] = ["wired", "dongle"],
) {
  const ids = productIds()
  const pids = kinds.flatMap((k) => [
    ...ids[k === "wired" ? "wired" : "dongle"],
  ])
  return navigator.hid.requestDevice({
    // both interfaces of one keyboard are a single entry in the picker
    filters: pids.flatMap((productId) =>
      [USAGE, EVENT_USAGE].map((usage) => ({
        vendorId: VENDOR_ID,
        productId,
        usagePage: USAGE_PAGE,
        usage,
      })),
    ),
  })
}

/** Pick the configuration interface: prefer the USB cable over the dongle. */
function pick(devices: HIDDevice[]) {
  const { dongle, wired } = productIds()
  const usable = devices.filter(isConfigInterface)
  return (
    usable.find((d) => wired.has(d.productId)) ??
    usable.find((d) => dongle.has(d.productId))
  )
}

/**
 * Connect to the keyboard. `choose` always shows the browser's device picker
 * (e.g. to switch from the dongle to the USB cable); otherwise a device the
 * browser already has permission for is used directly.
 */
export async function connect(
  onDisconnect: (k: Keyboard, reason: CloseReason) => void,
  {
    choose = false,
    hidDevice,
    noPicker = false,
  }: {
    choose?: boolean
    /** Only use devices the browser may already use (no user gesture). */
    noPicker?: boolean
    /** Connect to this device (already permitted) instead of picking one. */
    hidDevice?: HIDDevice
  } = {},
): Promise<Keyboard | null> {
  if (!("hid" in navigator)) {
    throw new Error(
      "This browser has no WebHID. Use Chrome, Chromium, Edge or Brave.",
    )
  }
  if (knownKeyboards.length === 0) {
    throw new Error(
      "No keyboard description was built in (run tools/extract_layout.py).",
    )
  }
  let hid =
    hidDevice ?? (choose ? undefined : pick(await navigator.hid.getDevices()))
  if (!hid && !noPicker) hid = pick(await requestKeyboards())
  if (!hid) return null
  if (!hid.opened) await hid.open()

  const port = new WebHidPort(hid)
  const isDongle = productIds().dongle.has(hid.productId)
  const dongle = isDongle ? new DongleLink(port) : null
  const link = new SerialLink(dongle ?? new WiredLink(port))
  const device = new AjazzDevice(link)

  try {
    const deviceId = await device.deviceId()
    const metadata = metadataForDeviceId(deviceId)
    if (!metadata) {
      throw new Error(
        `Unsupported keyboard (firmware id ${deviceId}). Only the AK680 MAX is supported.`,
      )
    }
    const firmwareVersion = await device.firmwareVersion()
    const keyboard = new AjazzKeyboard(
      hid,
      device,
      `ajazz-${deviceId}`,
      metadata,
      firmwareVersion,
      await openEvents(hid),
    )
    const onHidDisconnect = (e: HIDConnectionEvent) => {
      if (e.device === hid) keyboard.disconnect("unplugged")
    }
    keyboard.onClosed = (reason) => {
      navigator.hid.removeEventListener("disconnect", onHidDisconnect)
      if (dongle) dongle.onOnlineChange = null
      onDisconnect(keyboard, reason)
    }
    if (dongle)
      dongle.onOnlineChange = (online) => keyboard.setOnline(online, dongle)
    navigator.hid.addEventListener("disconnect", onHidDisconnect)
    return keyboard
  } catch (err) {
    await hid.close().catch(() => {})
    throw err
  }
}
