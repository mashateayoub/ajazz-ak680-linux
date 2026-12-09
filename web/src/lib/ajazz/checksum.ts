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

/** Rongyuan feature-report checksum kinds (vendor enum `CheckSumType`). */
export const Checksum = { BIT7: 0, BIT8: 1, NONE: 2 } as const
export type Checksum = (typeof Checksum)[keyof typeof Checksum]

/** Every command and reply is one 64-byte feature report (report ID 0). */
export const REPORT_LEN = 64

/**
 * Pad `msg` to 64 bytes and apply the checksum in place:
 * BIT7: byte 7 = ~(sum of bytes 0..6); BIT8: byte 8 = ~(sum of bytes 0..7).
 * (Recovered from iot_driver.exe, see docs/PROTOCOL.md.)
 */
export function frame(msg: ArrayLike<number>, checksum: Checksum): Uint8Array {
  if (msg.length > REPORT_LEN) {
    throw new RangeError(`command longer than ${REPORT_LEN} bytes`)
  }
  const out = new Uint8Array(REPORT_LEN)
  out.set(Array.from(msg))
  const end =
    checksum === Checksum.BIT7 ? 7 : checksum === Checksum.BIT8 ? 8 : -1
  if (end > 0) {
    let sum = 0
    for (let i = 0; i < end; i++) sum += out[i]
    out[end] = ~sum & 0xff
  }
  return out
}
