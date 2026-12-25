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
import { afterEach, describe, expect, it, vi } from "vitest"
import { knownKeyboards, loadKeyboards } from "./metadata"

const description = {
  name: "Test 1",
  deviceIds: [1],
  vendorId: 1,
  productIds: { dongle: 1, wired: [2] },
  travel: {
    max: 3.5,
    changeMax: 1,
    step: 0.01,
    deadZoneMax: 1,
    deadZoneStep: 0.01,
    rtMin: 0.01,
    rtMax: 1,
  },
  layout: { labels: [], keymap: [] },
  keyNames: {},
  defaultMatrix: new Array(128).fill(0),
}

describe("loadKeyboards", () => {
  const builtIn = [...knownKeyboards]
  afterEach(() => {
    knownKeyboards.splice(0, Infinity, ...builtIn)
    vi.restoreAllMocks()
  })
  const none = () => knownKeyboards.splice(0)

  it("loads the installed description if none was built in", async () => {
    none()
    const fetch = vi.fn(async () => Response.json(description))
    await loadKeyboards(fetch)
    expect(fetch).toHaveBeenCalledWith("/devices/ak680max.json")
    expect(knownKeyboards.map((k) => k.name)).toEqual(["Test 1"])
    // not again when the layout loads once more
    await loadKeyboards(fetch)
    expect(knownKeyboards).toHaveLength(1)
  })

  it("goes on without one if there is none, or it is broken", async () => {
    none()
    vi.spyOn(console, "error").mockImplementation(() => {})
    const page = new Response("<!doctype html>", {
      headers: { "content-type": "text/html" },
    })
    for (const res of [
      page,
      new Response("", { status: 404 }),
      Response.json({ name: "Test 1" }),
    ])
      await loadKeyboards(async () => res)
    expect(knownKeyboards).toEqual([])
  })
})
