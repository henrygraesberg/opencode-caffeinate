import { describe, expect, test } from "bun:test"
import { notifyUpdateIfAvailable } from "../src/tui-update.ts"

describe("notifyUpdateIfAvailable", () => {
  test("shows an alert when an update is available", async () => {
    const alerts: { title: string; message: string }[] = []
    const shown = await notifyUpdateIfAvailable({
      rpc: {
        status: async () => ({
          available: true,
          current: "0.3.0",
          latest: "0.4.0",
          releaseUrl: "https://example.test/release",
        }),
      },
      location: { directory: "/tmp" },
      alert: (title, message) => {
        alerts.push({ title, message })
      },
    })
    expect(shown).toBe(true)
    expect(alerts).toHaveLength(1)
    expect(alerts[0].title).toContain("Update")
    expect(alerts[0].message).toContain("v0.4.0")
    expect(alerts[0].message).toContain("v0.3.0")
    expect(alerts[0].message).toContain("npx --yes github:henrygraesberg/opencode-caffeinate")
    expect(alerts[0].message).toContain("https://example.test/release")
  })

  test("does nothing when no update is available", async () => {
    let alerted = false
    const shown = await notifyUpdateIfAvailable({
      rpc: { status: async () => ({ available: false, current: "0.3.0" }) },
      alert: () => {
        alerted = true
      },
    })
    expect(shown).toBe(false)
    expect(alerted).toBe(false)
  })

  test("retries transient RPC failures before giving up", async () => {
    let calls = 0
    const alerts: string[] = []
    const shown = await notifyUpdateIfAvailable({
      rpc: {
        status: async () => {
          calls += 1
          if (calls < 3) throw new Error("rpc unavailable")
          return { available: true, current: "0.3.0", latest: "0.4.0" }
        },
      },
      alert: (_title, message) => {
        alerts.push(message)
      },
      retryDelayMs: 0,
      maxAttempts: 5,
    })
    expect(shown).toBe(true)
    expect(calls).toBe(3)
    expect(alerts).toHaveLength(1)
  })

  test("returns false without alerting when all RPC attempts fail", async () => {
    let calls = 0
    let alerted = false
    const shown = await notifyUpdateIfAvailable({
      rpc: {
        status: async () => {
          calls += 1
          throw new Error("rpc unavailable")
        },
      },
      alert: () => {
        alerted = true
      },
      retryDelayMs: 0,
      maxAttempts: 3,
    })
    expect(shown).toBe(false)
    expect(calls).toBe(3)
    expect(alerted).toBe(false)
  })

  test("ignores malformed status payloads and alert failures", async () => {
    expect(
      await notifyUpdateIfAvailable({
        rpc: { status: async () => ({ available: true, current: "0.3.0" }) },
        alert: () => {
          throw new Error("should not be called")
        },
      }),
    ).toBe(false)

    expect(
      await notifyUpdateIfAvailable({
        rpc: { status: async () => ({ available: true, current: "0.3.0", latest: "0.4.0" }) },
        alert: () => {
          throw new Error("dialog failed")
        },
      }),
    ).toBe(false)
  })
})
