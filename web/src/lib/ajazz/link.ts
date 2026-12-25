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

import { Checksum, frame, REPORT_LEN } from "./checksum"

/** One 64-byte feature report in each direction (report ID 0, not included). */
export interface FeaturePort {
  send(data: Uint8Array): Promise<void>
  receive(): Promise<Uint8Array>
}

export type Sleep = (ms: number) => Promise<void>
export const sleep: Sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** WebHID feature reports on the vendor collection (usage page 0xFFFF, usage 2). */
export class WebHidPort implements FeaturePort {
  constructor(readonly device: HIDDevice) {}

  async send(data: Uint8Array) {
    await this.device.sendFeatureReport(0, data as Uint8Array<ArrayBuffer>)
  }

  async receive() {
    const view = await this.device.receiveFeatureReport(0)
    let bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength)
    // Some platforms keep the (zero) report ID in front of the data.
    if (bytes.length === REPORT_LEN + 1 && bytes[0] === 0)
      bytes = bytes.subarray(1)
    const out = new Uint8Array(REPORT_LEN)
    out.set(bytes.subarray(0, REPORT_LEN))
    return out
  }
}

/** A request/response channel to the keyboard itself. */
export interface Link {
  readonly wireless: boolean
  /**
   * Send a command; the keyboard's reply is discarded. Like the vendor's
   * writeFeatureCmd it first waits `delay` ms (default 10).
   */
  write(
    msg: ArrayLike<number>,
    checksum?: Checksum,
    delay?: number,
  ): Promise<void>
  /**
   * Send a command to the receiving device itself, never relayed to the
   * keyboard (the dongle's own commands such as [0xFE, 0x40]); no reply.
   */
  control(msg: ArrayLike<number>, checksum?: Checksum): Promise<void>
  /** Send a command and return the keyboard's 64-byte reply. */
  query(
    msg: ArrayLike<number>,
    checksum?: Checksum,
    delay?: number,
  ): Promise<Uint8Array>
}

/**
 * Pause after a write, ms. The keyboard acknowledges a command before it is
 * done with it; of keymap writes sent back to back it stores the first two
 * and drops the rest (measured: 20 ms are enough).
 */
export const WRITE_GAP = 40

/** USB cable: plain SET_FEATURE / GET_FEATURE (vendor waits 5 ms in between). */
export class WiredLink implements Link {
  readonly wireless = false
  constructor(
    private port: FeaturePort,
    private wait: Sleep = sleep,
  ) {}

  async control(msg: ArrayLike<number>, checksum: Checksum = Checksum.NONE) {
    await this.port.send(frame(msg, checksum))
    await this.wait(10)
  }

  async write(
    msg: ArrayLike<number>,
    checksum: Checksum = Checksum.BIT7,
    delay = 10,
  ) {
    await this.send(msg, checksum, delay)
    await this.wait(WRITE_GAP)
  }

  private async send(
    msg: ArrayLike<number>,
    checksum: Checksum,
    delay: number,
  ) {
    await this.wait(delay)
    await this.port.send(frame(msg, checksum))
  }

  async query(
    msg: ArrayLike<number>,
    checksum: Checksum = Checksum.BIT7,
    delay = 10,
  ) {
    await this.send(msg, checksum, delay)
    await this.wait(5)
    return this.port.receive()
  }
}

/** Raised when the keyboard behind the dongle is asleep or switched off. */
export class NotOnlineError extends Error {
  constructor() {
    super("Keyboard is not online. Press a key to wake it up.")
    this.name = "NotOnlineError"
  }
}

export const DONGLE = {
  STATUS: 0xf7,
  SELECT: 0xf6,
  FETCH: 0xfc,
  /** route code for the keyboard slot: 0x0D050A >> (8 * slot), slot 0 */
  KEYBOARD: 0x0a,
  ONLINE_TRIES: 15,
  ONLINE_INTERVAL: 100,
  REPLY_TIMEOUT: 1500,
  REPLY_POLL: 4,
  STATUS_FRESH: 1000,
} as const

export type DongleStatus = {
  keyboardBattery: number
  keyboardOnline: boolean
  keyboardPresent: boolean
  replyReady: boolean
}

/** Decode the dongle's [0xF7] reply (vendor decoder at 0x576961). */
export function decodeDongleStatus(r: Uint8Array): DongleStatus {
  const present = r[6] === 1 || r[6] === 3
  return {
    keyboardBattery: r[1],
    keyboardOnline: present && r[3] === 0,
    keyboardPresent: present,
    replyReady: r[5] === 1,
  }
}

/**
 * 2.4 GHz dongle (3151:5026) relay, ported from driver/ajazz_iot_driver.py
 * (`_dongle_route`, `_dongle_fetch`), which follows the vendor's
 * FUN_0056d160 -> FUN_0056bb30 -> FUN_0056c520:
 *   wait until the keyboard slot is online ([F7] polls), route to it once
 *   ([F6, 0x0A], 10 ms), send the command, poll [F7] until reply-ready, then
 *   [FC] copies the keyboard's reply into the dongle's feature buffer.
 */
export class DongleLink implements Link {
  readonly wireless = true
  status: DongleStatus | null = null
  private statusAt = -Infinity
  private routed = false
  /** Called when the keyboard behind the dongle goes offline or comes back. */
  onOnlineChange: ((online: boolean) => void) | null = null
  private lastOnline: boolean | null = null

  constructor(
    private port: FeaturePort,
    private wait: Sleep = sleep,
    private now: () => number = () => performance.now(),
  ) {}

  async readStatus(): Promise<DongleStatus> {
    for (let i = 0; i < 10; i++) {
      await this.port.send(frame([DONGLE.STATUS], Checksum.NONE))
      await this.wait(2)
      const r = await this.port.receive()
      if (r.some((b) => b !== 0)) {
        this.status = decodeDongleStatus(r)
        this.statusAt = this.now()
        const online = this.status.keyboardOnline
        if (online !== this.lastOnline) {
          this.lastOnline = online
          this.onOnlineChange?.(online)
        }
        return this.status
      }
      await this.wait(10)
    }
    throw new Error("Dongle status unavailable")
  }

  private async route() {
    const fresh = this.now() - this.statusAt < DONGLE.STATUS_FRESH
    if (!(fresh && this.status?.keyboardOnline)) {
      let online = false
      for (let i = 0; i < DONGLE.ONLINE_TRIES; i++) {
        if ((await this.readStatus()).keyboardOnline) {
          online = true
          break
        }
        await this.wait(DONGLE.ONLINE_INTERVAL)
      }
      if (!online) throw new NotOnlineError()
    }
    if (!this.routed) {
      await this.port.send(
        frame([DONGLE.SELECT, DONGLE.KEYBOARD], Checksum.NONE),
      )
      await this.wait(10)
      this.routed = true
    }
  }

  private async waitReply() {
    const deadline = this.now() + DONGLE.REPLY_TIMEOUT
    await this.wait(3)
    while (!(await this.readStatus()).replyReady) {
      if (this.now() > deadline)
        throw new Error("Keyboard did not answer (f7 wait read timeout)")
      await this.wait(DONGLE.REPLY_POLL)
    }
  }

  /** Command for the dongle itself (not routed), then 10 ms (vendor FUN_0056ab90). */
  async control(msg: ArrayLike<number>, checksum: Checksum = Checksum.NONE) {
    await this.port.send(frame(msg, checksum))
    await this.wait(10)
  }

  private async send(
    msg: ArrayLike<number>,
    checksum: Checksum,
    delay: number,
  ) {
    await this.wait(delay)
    await this.route()
    await this.port.send(frame(msg, checksum))
  }

  async write(
    msg: ArrayLike<number>,
    checksum: Checksum = Checksum.BIT7,
    delay = 10,
  ) {
    await this.send(msg, checksum, delay)
    // Wait until the keyboard reports it has processed the command, so the
    // next one can't overtake it inside the dongle and so a write that never
    // reached the keyboard (it went to sleep, link lost) is reported.
    try {
      await this.waitReply()
    } catch (err) {
      throw new Error(
        `Write not confirmed by the keyboard: ${err instanceof Error ? err.message : err}`,
      )
    }
    await this.wait(WRITE_GAP)
  }

  async query(
    msg: ArrayLike<number>,
    checksum: Checksum = Checksum.BIT7,
    delay = 10,
  ) {
    // About one read in 5000 is lost on the way (measured), so a backup would
    // fail now and then. Asking the same again does no harm.
    try {
      await this.send(msg, checksum, delay)
      await this.waitReply()
    } catch (err) {
      if (err instanceof NotOnlineError) throw err
      await this.send(msg, checksum, delay)
      await this.waitReply()
    }
    await this.port.send(frame([DONGLE.FETCH], Checksum.NONE))
    await this.wait(5)
    return this.port.receive()
  }
}

/** Serialises transactions: the dongle can only handle one at a time. */
export class SerialLink implements Link {
  private tail: Promise<unknown> = Promise.resolve()
  constructor(readonly inner: Link) {}

  get wireless() {
    return this.inner.wireless
  }

  private run<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.tail.then(fn, fn)
    this.tail = next.catch(() => undefined)
    return next
  }

  write(msg: ArrayLike<number>, checksum?: Checksum, delay?: number) {
    return this.run(() => this.inner.write(msg, checksum, delay))
  }

  control(msg: ArrayLike<number>, checksum?: Checksum) {
    return this.run(() => this.inner.control(msg, checksum))
  }

  query(msg: ArrayLike<number>, checksum?: Checksum, delay?: number) {
    return this.run(() => this.inner.query(msg, checksum, delay))
  }

  /** Run several commands back to back without other traffic in between. */
  batch<T>(fn: (link: Link) => Promise<T>): Promise<T> {
    return this.run(() => fn(this.inner))
  }
}
