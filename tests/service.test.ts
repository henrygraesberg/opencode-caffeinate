import { describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import {
  basicAuthHeader,
  defaultServiceInfoPath,
  fetchActiveSessionIDs,
  loadServiceInfo,
  parseServiceInfo,
  type FetchLike,
} from "../src/service.ts"

function withTempFile(contents: string, fn: (filePath: string) => Promise<void>) {
  return async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "session-caffeinate-test-"))
    const filePath = path.join(dir, "service.json")
    writeFileSync(filePath, contents)
    try {
      await fn(filePath)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
}

describe("defaultServiceInfoPath", () => {
  test("uses the XDG state directory when set", () => {
    expect(defaultServiceInfoPath({ XDG_STATE_HOME: "/tmp/state" }, "/home/user")).toBe(
      path.join("/tmp/state", "opencode", "service.json"),
    )
  })

  test("falls back to ~/.local/state", () => {
    expect(defaultServiceInfoPath({}, "/home/user")).toBe(
      path.join("/home/user", ".local", "state", "opencode", "service.json"),
    )
  })
})

describe("parseServiceInfo", () => {
  test("reads url, pid, and password", () => {
    expect(parseServiceInfo({ url: "http://127.0.0.1:4096", pid: 42, password: "secret" })).toEqual({
      url: "http://127.0.0.1:4096",
      pid: 42,
      password: "secret",
    })
  })

  test("accepts entries without pid or password", () => {
    expect(parseServiceInfo({ url: "http://127.0.0.1:4096" })).toEqual({
      url: "http://127.0.0.1:4096",
      pid: undefined,
      password: undefined,
    })
  })

  test("rejects values without a url", () => {
    expect(parseServiceInfo({ pid: 42 })).toBeUndefined()
    expect(parseServiceInfo({ url: "" })).toBeUndefined()
    expect(parseServiceInfo(null)).toBeUndefined()
    expect(parseServiceInfo("not an object")).toBeUndefined()
  })
})

describe("loadServiceInfo", () => {
  test("returns undefined for missing files and invalid JSON", async () => {
    expect(await loadServiceInfo(path.join(os.tmpdir(), "does-not-exist-session-caffeinate.json"))).toBeUndefined()
    const dir = mkdtempSync(path.join(os.tmpdir(), "session-caffeinate-test-"))
    try {
      const filePath = path.join(dir, "service.json")
      writeFileSync(filePath, "not json")
      expect(await loadServiceInfo(filePath)).toBeUndefined()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test(
    "parses a service registration file",
    withTempFile(JSON.stringify({ url: "http://127.0.0.1:4096", pid: 99, password: "secret" }), async (filePath) => {
      expect(await loadServiceInfo(filePath)).toEqual({ url: "http://127.0.0.1:4096", pid: 99, password: "secret" })
    }),
  )
})

describe("basicAuthHeader", () => {
  test("encodes opencode:<password> as HTTP Basic auth", () => {
    const header = basicAuthHeader("secret")
    expect(header).toBe(`Basic ${Buffer.from("opencode:secret").toString("base64")}`)
    expect(Buffer.from(header.slice("Basic ".length), "base64").toString("utf8")).toBe("opencode:secret")
  })
})

describe("fetchActiveSessionIDs", () => {
  const service = (overrides: Record<string, unknown> = {}) =>
    JSON.stringify({ url: "http://127.0.0.1:4096", pid: 4242, password: "secret", ...overrides })

  test(
    "requests active sessions with basic auth and keeps only running ones",
    withTempFile(service(), async (servicePath) => {
      let seenURL = ""
      let seenHeaders: Record<string, string> = {}
      const fetchImpl: FetchLike = async (input, init) => {
        seenURL = input
        seenHeaders = init.headers
        return {
          ok: true,
          json: async () => ({
            data: {
              ses_a: { type: "running" },
              ses_b: { type: "running" },
              ses_c: { type: "idle" },
            },
          }),
        }
      }

      expect(await fetchActiveSessionIDs({ servicePath, pid: 4242, fetchImpl })).toEqual(["ses_a", "ses_b"])
      expect(seenURL).toBe("http://127.0.0.1:4096/api/session/active")
      expect(seenHeaders.Authorization).toBe(basicAuthHeader("secret"))
    }),
  )

  test("passes the abort signal through to fetch", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "session-caffeinate-test-"))
    try {
      const servicePath = path.join(dir, "service.json")
      writeFileSync(servicePath, service())
      const controller = new AbortController()
      let seenSignal: AbortSignal | undefined
      const fetchImpl: FetchLike = async (_input, init) => {
        seenSignal = init.signal
        return { ok: true, json: async () => ({ data: {} }) }
      }
      await fetchActiveSessionIDs({ servicePath, pid: 4242, signal: controller.signal, fetchImpl })
      expect(seenSignal).toBe(controller.signal)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test(
    "ignores a service registration owned by another process",
    withTempFile(service(), async (servicePath) => {
      let called = false
      const fetchImpl: FetchLike = async () => {
        called = true
        return { ok: true, json: async () => ({ data: {} }) }
      }
      expect(await fetchActiveSessionIDs({ servicePath, pid: 9999, fetchImpl })).toBeUndefined()
      expect(called).toBe(false)
    }),
  )

  test(
    "returns undefined when the password is missing or the response fails",
    withTempFile(service({ password: undefined }), async (servicePath) => {
      let called = false
      const fetchImpl: FetchLike = async () => {
        called = true
        return { ok: true, json: async () => ({ data: {} }) }
      }
      expect(await fetchActiveSessionIDs({ servicePath, pid: 4242, fetchImpl })).toBeUndefined()
      expect(called).toBe(false)
    }),
  )

  test(
    "returns undefined for non-ok responses, unexpected bodies, and network errors",
    withTempFile(service(), async (servicePath) => {
      const responses: FetchLike[] = [
        async () => ({ ok: false, json: async () => ({ data: {} }) }),
        async () => ({ ok: true, json: async () => ({}) }),
        async () => ({ ok: true, json: async () => ({ data: [] }) }),
        async () => ({ ok: true, json: async () => null }),
        async () => {
          throw new Error("connection refused")
        },
      ]
      for (const fetchImpl of responses) {
        expect(await fetchActiveSessionIDs({ servicePath, pid: 4242, fetchImpl })).toBeUndefined()
      }
    }),
  )

  test("returns undefined when the service file does not exist", async () => {
    let called = false
    const fetchImpl: FetchLike = async () => {
      called = true
      return { ok: true, json: async () => ({ data: {} }) }
    }
    expect(
      await fetchActiveSessionIDs({
        servicePath: path.join(os.tmpdir(), "missing-session-caffeinate-service.json"),
        pid: 4242,
        fetchImpl,
      }),
    ).toBeUndefined()
    expect(called).toBe(false)
  })
})
