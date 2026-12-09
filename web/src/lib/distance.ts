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

/** Travel values on the wire are hundredths of a millimetre. */
export const TRAVEL_UNITS_PER_MM = 100

export const mmToUnits = (mm: number) => Math.round(mm * TRAVEL_UNITS_PER_MM)
export const unitsToMm = (v: number) => v / TRAVEL_UNITS_PER_MM

export function displayTravel(v: number, decimal = 2) {
  return unitsToMm(v).toFixed(decimal)
}
