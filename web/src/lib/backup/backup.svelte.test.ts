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
import { hidKeycode } from "$lib/ajazz/protocol"
import { DemoKeyboard } from "$lib/keyboard/demo-keyboard.svelte"
import { keyboardMetadataSchema } from "$lib/keyboard/metadata"
import { describe, expect, it } from "vitest"
import {
  backupGaps,
  compareBackups,
  createBackup,
  parseBackup,
  restoreBackup,
  type Backup,
} from "."

const Q = 8
const W = 14
const E = 20

// made up: the real layout is generated and not in a clean checkout
const metadata = keyboardMetadataSchema.parse({
  name: "Test",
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
  layout: { keymap: [[{ key: Q }, { key: W }, { key: E }]] },
  keyNames: { [Q]: "Q", [W]: "W", [E]: "E" },
  defaultMatrix: Array.from({ length: 128 }, (_, i) =>
    i === Q
      ? hidKeycode(20)
      : i === W
        ? hidKeycode(26)
        : i === E
          ? hidKeycode(8)
          : 0,
  ),
})
const newKeyboard = () => new DemoKeyboard(metadata)

/** A keyboard with something set everywhere, on profile 3. */
async function configured() {
  const kb = newKeyboard()
  await kb.setKey({ profile: 1, layer: 0, key: Q, keycode: hidKeycode(29) })
  await kb.setFnKey({ os: "mac", fnIndex: 0 }, Q, hidKeycode(30))
  await kb.setProfile(1)
  await kb.setAdvancedKeys(1, [
    {
      key: W,
      next: { type: "modTap", tap: hidKeycode(26), hold: 0x5000000, time: 180 },
    },
    {
      key: E,
      next: {
        type: "dks",
        start: 90,
        bindings: [0, 1, 2, 3].map((i) => ({
          keycode: hidKeycode(4 + i),
          stages: [1, 0, 2, 0],
        })),
      },
    },
  ])
  await kb.setTravel({ keys: [Q], patch: { actuation: 25 } })
  await kb.setRapidTrigger({ keys: [Q], enabled: true })
  await kb.setProfile(2)
  await kb.setLighting({
    mode: 4,
    brightness: 2,
    speed: 1,
    option: 1,
    rainbow: false,
    rgb: [1, 2, 3],
  })
  await kb.setMacro(7, {
    repeat: 2,
    events: [
      { type: "button", button: 0, down: true, delay: 5 },
      { type: "move", dx: -128, dy: 127, delay: 5 },
    ],
  })
  const picture = await kb.getPicture(4)
  picture[Q] = [9, 8, 7]
  await kb.setPicture(4, picture)
  await kb.setSleepTimes({ ...(await kb.getSleepTimes()), wireless: 600 })
  await kb.setKeyboardOptions({
    ...(await kb.getKeyboardOptions()),
    os: "mac",
    rtStability: 3,
  })
  return kb
}
const reread = (b: Backup, kb = newKeyboard()) =>
  parseBackup(JSON.stringify(b), kb)

describe("backup", () => {
  it("holds everything, and leaves the keyboard on its profile", async () => {
    const kb = await configured()
    const steps: number[] = []
    const backup = await createBackup(kb, (_, done) => steps.push(done))
    expect(await kb.getProfile()).toBe(2)
    expect(backup.activeProfile).toBe(2)
    expect(backup.profiles[1].keymap[Q]).toBe(hidKeycode(29))
    expect(backup.profiles[1].advanced[E]?.type).toBe("dks")
    expect(backup.fnLayers.mac[Q]).toBe(hidKeycode(30))
    expect(backupGaps(backup)).toEqual([])
    expect(steps[0]).toBe(0)
    expect(steps.every((s, i) => s < 1 && (i === 0 || s > steps[i - 1]))).toBe(
      true,
    )
    expect(compareBackups(backup, reread(backup), metadata)).toEqual([])
  })

  it("restores a keyboard after a reset", async () => {
    const backup = reread(await createBackup(await configured()))
    const kb = newKeyboard()
    const { before, differences } = await restoreBackup(kb, backup)
    expect(differences).toEqual([])
    expect(await kb.getProfile()).toBe(2)
    expect(compareBackups(backup, await createBackup(kb), metadata)).toEqual([])
    // and back to what it was
    expect((await restoreBackup(kb, before)).differences).toEqual([])
    expect((await kb.getBaseLayer(1))[W]).toBe(metadata.defaultMatrix[W])
  })

  it("names what reads back different", async () => {
    const kb = await configured()
    const backup = reread(await createBackup(kb))
    kb.setPicture = async () => {}
    kb.setLighting = async () => {}
    backup.pictures[0][0] = [1, 1, 1]
    backup.profiles[0].lighting.mode = 2
    const { differences } = await restoreBackup(kb, backup)
    expect(differences).toEqual(["Profile 1, lighting", "Picture 1"])
  })

  it("hands out the old settings before it writes", async () => {
    const kb = await configured()
    const backup = reread(await createBackup(kb))
    backup.sleep.wireless = 60
    kb.setSleepTimes = async () => {
      throw new Error("asleep")
    }
    let before: Backup | undefined
    await expect(
      restoreBackup(kb, backup, undefined, (b) => (before = b)),
    ).rejects.toThrow("asleep")
    expect(before?.sleep.wireless).toBe(600)
  })

  it("is refused for another keyboard, and if it isn't one", async () => {
    const kb = newKeyboard()
    const backup = await createBackup(kb)
    const text = (b: unknown) => () => parseBackup(JSON.stringify(b), kb)
    expect(text(backup)).not.toThrow()
    expect(() => parseBackup("{", kb)).toThrow("not a keyboard backup")
    expect(text({ ...backup, version: 2 })).toThrow("not a keyboard backup")
    expect(
      text({ ...backup, keyboard: { ...backup.keyboard, id: "ajazz-1" } }),
    ).toThrow("another keyboard")
    backup.profiles[0].travel[Q].actuation = 5000
    expect(text(backup)).toThrow("50.00 mm on Q")
  })
})
