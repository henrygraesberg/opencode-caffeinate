import { describe, expect, test } from "bun:test"
import { offerUpdate, type UpdateInfo } from "../src/tui-update.ts"

const sha256 = "c".repeat(64)
const available = {
  available: true,
  current: "0.3.0",
  latest: "0.4.0",
  releaseUrl: "https://example.test/release",
  sha256,
}

describe("offerUpdate", () => {
  test("asks for confirmation and runs the updater when accepted", async () => {
    const prompts: { title: string; message: string }[] = []
    const updates: UpdateInfo[] = []
    const outcome = await offerUpdate({
      rpc: { status: async () => available },
      location: { directory: "/tmp" },
      confirm: async (title, message) => {
        prompts.push({ title, message })
        return true
      },
      update: async (info) => {
        updates.push(info)
      },
    })

    expect(outcome).toBe("updated")
    expect(prompts).toHaveLength(1)
    expect(prompts[0].title).toContain("Update")
    expect(prompts[0].message).toContain("v0.4.0")
    expect(prompts[0].message).toContain("v0.3.0")
    expect(prompts[0].message).toContain("Update now?")
    expect(updates).toEqual([{ current: "0.3.0", latest: "0.4.0", releaseUrl: "https://example.test/release", sha256 }])
  })

  test.each([false, undefined])("does nothing when the user declines (%s)", async (answer) => {
    let updated = false
    const outcome = await offerUpdate({
      rpc: { status: async () => available },
      confirm: async () => answer,
      update: async () => {
        updated = true
      },
    })
    expect(outcome).toBe("declined")
    expect(updated).toBe(false)
  })

  test("does nothing when no update is available", async () => {
    let prompted = false
    const outcome = await offerUpdate({
      rpc: { status: async () => ({ available: false, current: "0.3.0" }) },
      confirm: async () => {
        prompted = true
        return true
      },
      update: async () => {},
    })
    expect(outcome).toBe("no-update")
    expect(prompted).toBe(false)
  })

  test("retries transient RPC failures before asking", async () => {
    let calls = 0
    const outcome = await offerUpdate({
      rpc: {
        status: async () => {
          calls += 1
          if (calls < 3) throw new Error("rpc unavailable")
          return available
        },
      },
      confirm: async () => true,
      update: async () => {},
      retryDelayMs: 0,
      maxAttempts: 5,
    })
    expect(outcome).toBe("updated")
    expect(calls).toBe(3)
  })

  test("returns no-update without prompting when all RPC attempts fail", async () => {
    let calls = 0
    let prompted = false
    const outcome = await offerUpdate({
      rpc: {
        status: async () => {
          calls += 1
          throw new Error("rpc unavailable")
        },
      },
      confirm: async () => {
        prompted = true
        return true
      },
      update: async () => {},
      retryDelayMs: 0,
      maxAttempts: 3,
    })
    expect(outcome).toBe("no-update")
    expect(calls).toBe(3)
    expect(prompted).toBe(false)
  })

  test("ignores malformed status payloads", async () => {
    for (const status of [{ available: true, current: "0.3.0" }, { available: true, latest: "0.4.0" }, null, "nope"]) {
      const outcome = await offerUpdate({
        rpc: { status: async () => status },
        confirm: async () => true,
        update: async () => {},
      })
      expect(outcome).toBe("no-update")
    }
  })

  test("reports updater failures through onUpdateError", async () => {
    const errors: unknown[] = []
    const failure = new Error("download failed")
    const outcome = await offerUpdate({
      rpc: { status: async () => available },
      confirm: async () => true,
      update: async () => {
        throw failure
      },
      onUpdateError: (error) => errors.push(error),
    })
    expect(outcome).toBe("failed")
    expect(errors).toEqual([failure])
  })

  test("treats a failing confirmation dialog as declined", async () => {
    let updated = false
    const outcome = await offerUpdate({
      rpc: { status: async () => available },
      confirm: async () => {
        throw new Error("dialog closed")
      },
      update: async () => {
        updated = true
      },
    })
    expect(outcome).toBe("declined")
    expect(updated).toBe(false)
  })
})
