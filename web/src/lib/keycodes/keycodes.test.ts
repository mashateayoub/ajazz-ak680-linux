import { Keycode } from "$lib/ajazz/keycodes"
import { packKeycode } from "$lib/ajazz/protocol"
import { describe, expect, it } from "vitest"
import { isProtectedKeycode } from "."

describe("protected bindings", () => {
  it("lets the app edit normal keys and clear keys", () => {
    expect(isProtectedKeycode(Keycode.KC_A)).toBe(false)
    expect(isProtectedKeycode(Keycode.KC_NO)).toBe(false)
    expect(isProtectedKeycode(Keycode.KC_FN)).toBe(false)
    expect(isProtectedKeycode(Keycode.KC_AUDIO_MUTE)).toBe(false)
  })
  it("lets the app edit macro keys it understands", () => {
    expect(isProtectedKeycode(packKeycode([9, 0, 2, 0]))).toBe(false)
    expect(isProtectedKeycode(packKeycode([9, 3, 2, 0]))).toBe(true)
  })
  it("protects lighting and connection keys, unknown codes", () => {
    expect(isProtectedKeycode(packKeycode([13, 1, 0, 0]))).toBe(true)
    expect(isProtectedKeycode(packKeycode([14, 1, 0, 0]))).toBe(true)
    expect(isProtectedKeycode(packKeycode([0x42, 1, 2, 3]))).toBe(true)
  })
})
