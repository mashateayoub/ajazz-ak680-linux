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

import { MAX_BRIGHTNESS, MAX_SPEED, type Lighting } from "$lib/ajazz/protocol"

/**
 * On-screen approximation of the keyboard's lighting effects, for the
 * preview only: the firmware draws its own animation, which can differ.
 * Positions are key centres in layout units, t is seconds.
 */
export type KeyPos = { key: number; x: number; y: number }
export type Rgb = [number, number, number]

const hsv = (h: number, s = 1, v = 1): Rgb => {
  const f = (n: number) => {
    const k = (n + (((h % 1) + 1) % 1) * 6) % 6
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1))
  }
  return [f(5) * 255, f(3) * 255, f(1) * 255]
}
const scale = ([r, g, b]: Rgb, k: number): Rgb => [r * k, g * k, b * k]
/** stable pseudo-random 0..1 per key */
const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return s - Math.floor(s)
}
const PICTURE_HUES = [0, 0.58, 0.8, 0.33, 0.1]

export function ledColor(
  l: Lighting,
  p: KeyPos,
  t: number,
  w: number,
  h: number,
): Rgb {
  if (l.mode === 0) return [0, 0, 0]
  const speed = 0.35 + (l.speed / MAX_SPEED) * 1.3
  const bright =
    l.mode === 13 ? 1 : 0.15 + (0.85 * l.brightness) / MAX_BRIGHTNESS
  const T = t * speed
  const cx = w / 2
  const cy = h / 2
  const dx = p.x - cx
  const dy = p.y - cy
  const dist = Math.hypot(dx, dy)
  // colour at a phase: rainbow walks the hue wheel, otherwise the set colour
  const col = (phase: number): Rgb =>
    l.rainbow ? hsv(phase) : [l.rgb[0], l.rgb[1], l.rgb[2]]
  const dir = l.option
  let c: Rgb
  let k = 1
  switch (l.mode) {
    case 1: // static
      c = col(p.x / w)
      break
    case 2: // breathing
      c = col(T * 0.1)
      k = 0.08 + 0.92 * (0.5 - 0.5 * Math.cos(T * 2))
      break
    case 3: // neon: whole board cycles the hue wheel
      c = hsv(T * 0.12)
      break
    case 4: {
      // wave: right, left, down, up
      const along = [p.x, -p.x, p.y, -p.y][dir] ?? p.x
      const ph = along / w - T * 0.4
      c = col(ph)
      if (!l.rainbow) k = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(ph * Math.PI * 4))
      break
    }
    case 5: // ripple from the centre
    case 9: {
      // converge: rings travel inwards
      const r = (T * 4) % (w * 0.75)
      const ring = l.mode === 5 ? r : w * 0.75 - r
      k = Math.exp(-((dist - ring) ** 2) / 1.5)
      c = col(dist / w + T * 0.1)
      break
    }
    case 6: // raindrop
    case 8: // reactive: random keys flash, as if typed
    case 16: {
      // dazzle
      const rate = l.mode === 16 ? 3 : 1
      const ph = (T * rate * 0.7 + hash(p.key) * 7) % 7
      k = ph < 1 ? 1 - ph : 0
      if (l.mode === 16) k = Math.max(0.15, k)
      c =
        l.mode === 16
          ? hsv(hash(p.key + Math.floor(T * rate)))
          : col(hash(p.key))
      break
    }
    case 19: {
      // reactive off: lit board, typed keys go dark
      const ph = (T * 0.7 + hash(p.key) * 7) % 7
      k = ph < 1 ? ph : 1
      c = col(p.x / w)
      break
    }
    case 7: {
      // snake through the rows
      const n =
        Math.round(p.y) * w + (dir === 1 && Math.round(p.y) % 2 ? w - p.x : p.x)
      const head = (T * 12) % (w * h)
      const behind = (head - n + w * h) % (w * h)
      k = behind < 5 ? 1 - behind / 5 : 0
      c = col(n / (w * h))
      break
    }
    case 10: {
      // sine wave
      const yy = cy + Math.sin(p.x * 0.5 - T * 2.5) * (h * 0.35)
      k = Math.exp(-((p.y - yy) ** 2) / 0.8)
      c = col(p.x / w - T * 0.1)
      break
    }
    case 11: {
      // kaleidoscope: hue by angle and radius
      const a = Math.atan2(dy, dx) / (2 * Math.PI)
      c = hsv(a + (dir ? -1 : 1) * (dist / w - T * 0.25))
      if (!l.rainbow) {
        c = col(0)
        k =
          0.3 +
          0.7 * (0.5 + 0.5 * Math.sin((a + dist / w - T * 0.3) * Math.PI * 6))
      }
      break
    }
    case 12: {
      // line wave: one bright column sweeping across
      const pos = ((T * 6) % (w + 4)) - 2
      const x = dir ? w - p.x : p.x
      k = Math.exp(-((x - pos) ** 2) / 1.2)
      c = col(p.x / w)
      break
    }
    case 13: // custom picture: show a placeholder pattern per picture number
      c = hsv((PICTURE_HUES[dir] ?? 0) + p.y * 0.05, 0.8)
      break
    case 14: {
      // laser: one horizontal beam bouncing up and down
      const yy = (Math.sin(T * 2) * 0.5 + 0.5) * (h - 1)
      k = Math.exp(-((p.y - yy) ** 2) / 0.25)
      c = col(p.x / w)
      break
    }
    case 15: {
      // circle wave: rotating arm
      const a = Math.atan2(dy, dx) / (2 * Math.PI)
      const arm = (((a + (dir ? 1 : -1) * T * 0.3) % 1) + 1) % 1
      k = 0.15 + 0.85 * arm ** 3
      c = col(a)
      break
    }
    case 17: // rain down
    case 18: {
      // meteor: streaks falling down the columns
      const col0 = Math.round(p.x)
      const head =
        ((T * (l.mode === 18 ? 6 : 3) + hash(col0) * 10) % (h + 3)) - 1
      const behind = head - p.y
      k = behind >= 0 && behind < 2.5 ? 1 - behind / 2.5 : 0
      c = col(hash(col0))
      break
    }
    default:
      c = col(0)
  }
  return scale(c, k * bright)
}
