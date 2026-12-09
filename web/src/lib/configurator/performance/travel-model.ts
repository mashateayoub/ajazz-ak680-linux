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

/**
 * A preview model of how a key turns travel into presses and releases. It
 * runs on the sampled live travel (a few samples per second over 2.4 GHz), so
 * it shows the shape of the behaviour, not the firmware's exact timing.
 * All distances are hundredths of a millimetre, depth grows downwards.
 */

export type Thresholds = {
  actuation: number
  release: number
  rtPress: number
  rtRelease: number
  rapidTrigger: boolean
  /** deepest depth that counts; travel below it is the bottom dead zone */
  limit?: number
}

export type KeyModelState = {
  pressed: boolean
  /** deepest point since the last press (RT release reference) */
  peak: number
  /** shallowest point since the last release (RT re-press reference) */
  trough: number
}

export const initialKeyState = (): KeyModelState => ({
  pressed: false,
  peak: 0,
  trough: 0,
})

/** Advance the model by one depth sample; returns the new state. */
export function stepKey(
  s: KeyModelState,
  raw: number,
  t: Thresholds,
): KeyModelState {
  // movement inside the bottom dead zone is ignored
  const depth = Math.min(raw, t.limit ?? Infinity)
  if (!t.rapidTrigger) {
    if (!s.pressed && depth >= t.actuation)
      return { pressed: true, peak: depth, trough: depth }
    if (s.pressed && depth < Math.min(t.release, t.actuation))
      return { pressed: false, peak: depth, trough: depth }
    return s
  }
  // Rapid Trigger: active below the actuation point, fully released above it
  if (depth < t.actuation) return { pressed: false, peak: depth, trough: depth }
  if (s.pressed) {
    const peak = Math.max(s.peak, depth)
    if (peak - depth >= t.rtRelease)
      return { pressed: false, peak, trough: depth }
    return { ...s, peak }
  }
  // released but below the actuation point: first entry presses at once,
  // afterwards it needs rtPress of downward movement from the trough
  const wasAbove = s.trough < t.actuation
  const trough = Math.min(s.trough, depth)
  if (wasAbove || depth - trough >= t.rtPress)
    return { pressed: true, peak: depth, trough }
  return { ...s, trough }
}

export type TravelEvent = { index: number; pressed: boolean }

/**
 * Run a trace from `init` (the state before the first sample); returns the
 * state after each sample and the edges.
 */
export function simulate(
  depths: number[],
  t: Thresholds,
  init: KeyModelState = initialKeyState(),
) {
  let s = init
  const states: boolean[] = []
  const events: TravelEvent[] = []
  depths.forEach((d, i) => {
    const next = stepKey(s, d, t)
    if (next.pressed !== s.pressed)
      events.push({ index: i, pressed: next.pressed })
    s = next
    states.push(s.pressed)
  })
  return { states, events }
}
