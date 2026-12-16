import { describe, expect, test } from "bun:test"
import { marqueeWindow } from "../src/tui/marquee"

describe("marqueeWindow", () => {
  const text = "abcdefghij"

  test("returns the full text when idle or short", () => {
    expect(marqueeWindow(text, false, 4, 4)).toBe(text)
    expect(marqueeWindow("abc", true, 2, 4)).toBe("abc")
  })

  test("slices a scrolling window at the offset and wraps", () => {
    expect(marqueeWindow(text, true, 0, 4)).toBe("abcd")
    expect(marqueeWindow(text, true, 2, 4)).toBe("cdef")
    expect(marqueeWindow(text, true, 13, 4)).toBe("abcd")
  })
})
