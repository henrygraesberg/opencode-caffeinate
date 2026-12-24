import { describe, expect, test } from "bun:test"
import { inhibitorCommand, spawnInhibitor } from "./inhibitor.ts"

describe("inhibitorCommand", () => {
  test("uses caffeinate on macOS, tied to the server pid", () => {
    expect(inhibitorCommand("darwin", 4242)).toEqual({
      command: "/usr/bin/caffeinate",
      args: ["-i", "-m", "-s", "-w", "4242"],
    })
  })

  test("returns undefined for unsupported platforms", () => {
    expect(inhibitorCommand("freebsd", 4242)).toBeUndefined()
  })
})

describe("spawnInhibitor", () => {
  test("throws for unsupported platforms", () => {
    expect(() => spawnInhibitor("freebsd", 4242)).toThrow(/not supported/)
  })
})
