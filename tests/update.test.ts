import { describe, expect, test } from "bun:test"
import {
  checkForUpdate,
  createUpdateChecker,
  isNewerVersion,
  parseSha256FromReleaseBody,
  parseVersion,
  RELEASES_URL,
  updatePromptMessage,
  type FetchLike,
} from "../src/update.ts"

interface FetchCall {
  url: string
  headers: Record<string, string>
  signal?: AbortSignal
}

function fakeFetch(body: unknown, options: { ok?: boolean } = {}) {
  const calls: FetchCall[] = []
  const fetchImpl: FetchLike = async (url, init) => {
    calls.push({ url, headers: init.headers, signal: init.signal })
    return { ok: options.ok ?? true, json: async () => body }
  }
  return { fetchImpl, calls }
}

describe("parseSha256FromReleaseBody", () => {
  const hash = "a".repeat(64)

  test("extracts the archive hash from the release notes body", () => {
    const body = `## Changes\n\n- Something\n\n## SHA-256\n\n\`\`\`\n${hash}  session-caffeinate.tar.gz\n\`\`\`\n`
    expect(parseSha256FromReleaseBody(body)).toBe(hash)
  })

  test("lowercases uppercase hashes and accepts any whitespace before the file name", () => {
    expect(parseSha256FromReleaseBody(`${"A".repeat(64)}\tsession-caffeinate.tar.gz`)).toBe("a".repeat(64))
  })

  test("ignores missing, malformed, or unrelated hashes", () => {
    expect(parseSha256FromReleaseBody(undefined)).toBeUndefined()
    expect(parseSha256FromReleaseBody("no hash here")).toBeUndefined()
    expect(parseSha256FromReleaseBody(`abc123  session-caffeinate.tar.gz`)).toBeUndefined()
    expect(parseSha256FromReleaseBody(`${hash}  other-file.tar.gz`)).toBeUndefined()
  })
})

describe("parseVersion", () => {
  test("parses v-prefixed and plain semver strings", () => {
    expect(parseVersion("0.3.0")).toEqual([0, 3, 0])
    expect(parseVersion("v1.2.3")).toEqual([1, 2, 3])
    expect(parseVersion(" 2.10.5 ")).toEqual([2, 10, 5])
  })

  test("rejects non-semver strings", () => {
    expect(parseVersion("latest")).toBeUndefined()
    expect(parseVersion("v1.2")).toBeUndefined()
    expect(parseVersion("1.2.3-beta.1")).toBeUndefined()
    expect(parseVersion("")).toBeUndefined()
  })
})

describe("isNewerVersion", () => {
  test("compares numeric components", () => {
    expect(isNewerVersion("0.2.1", "0.3.0")).toBe(true)
    expect(isNewerVersion("0.2.1", "0.2.2")).toBe(true)
    expect(isNewerVersion("0.2.1", "1.0.0")).toBe(true)
    expect(isNewerVersion("0.9.0", "0.10.0")).toBe(true)
  })

  test("is false for equal, older, or invalid versions", () => {
    expect(isNewerVersion("0.3.0", "0.3.0")).toBe(false)
    expect(isNewerVersion("0.3.0", "0.2.9")).toBe(false)
    expect(isNewerVersion("1.0.0", "0.9.9")).toBe(false)
    expect(isNewerVersion("0.3.0", "not-a-version")).toBe(false)
    expect(isNewerVersion("bad", "0.3.0")).toBe(false)
  })
})

describe("checkForUpdate", () => {
  test("returns update info when the latest release is newer", async () => {
    const { fetchImpl, calls } = fakeFetch({
      tag_name: "v0.4.0",
      html_url: "https://github.com/henrygraesberg/opencode-caffeinate/releases/tag/v0.4.0",
    })
    const update = await checkForUpdate({ current: "0.3.0", fetchImpl })
    expect(update).toEqual({
      current: "0.3.0",
      latest: "0.4.0",
      releaseUrl: "https://github.com/henrygraesberg/opencode-caffeinate/releases/tag/v0.4.0",
    })
    expect(calls).toHaveLength(1)
    expect(calls[0].url).toContain("api.github.com/repos/henrygraesberg/opencode-caffeinate/releases/latest")
    expect(calls[0].headers.Accept).toBe("application/vnd.github+json")
    expect(calls[0].headers["User-Agent"]).toContain("0.3.0")
    expect(calls[0].signal).toBeDefined()
  })

  test("includes the archive SHA-256 hash from the release body when present", async () => {
    const hash = "b".repeat(64)
    const { fetchImpl } = fakeFetch({
      tag_name: "v0.4.1",
      html_url: "https://github.com/henrygraesberg/opencode-caffeinate/releases/tag/v0.4.1",
      body: `## Changes\n\n- Fixed things\n\n## SHA-256\n\n\`\`\`\n${hash}  session-caffeinate.tar.gz\n\`\`\`\n`,
    })
    const update = await checkForUpdate({ current: "0.4.0", fetchImpl })
    expect(update).toEqual({
      current: "0.4.0",
      latest: "0.4.1",
      releaseUrl: "https://github.com/henrygraesberg/opencode-caffeinate/releases/tag/v0.4.1",
      sha256: hash,
    })
  })

  test("omits sha256 when the release body has no valid archive hash", async () => {
    const { fetchImpl } = fakeFetch({
      tag_name: "v0.4.1",
      html_url: "https://github.com/henrygraesberg/opencode-caffeinate/releases/tag/v0.4.1",
      body: "## Changes\n\n- No hash here\n",
    })
    const update = await checkForUpdate({ current: "0.4.0", fetchImpl })
    expect(update?.sha256).toBeUndefined()
  })

  test("accepts tags without a v prefix and falls back to the releases URL", async () => {
    const { fetchImpl } = fakeFetch({ tag_name: "0.4.0" })
    const update = await checkForUpdate({ current: "0.3.0", fetchImpl })
    expect(update).toEqual({ current: "0.3.0", latest: "0.4.0", releaseUrl: RELEASES_URL })
  })

  test("returns undefined when up to date or when the tag is older or invalid", async () => {
    for (const tag of ["v0.3.0", "v0.2.9", "not-a-version", undefined, 42]) {
      const { fetchImpl } = fakeFetch({ tag_name: tag })
      expect(await checkForUpdate({ current: "0.3.0", fetchImpl })).toBeUndefined()
    }
  })

  test("returns undefined for non-ok responses, malformed bodies, and network errors", async () => {
    const nonOk = fakeFetch({ tag_name: "v9.9.9" }, { ok: false })
    expect(await checkForUpdate({ current: "0.3.0", fetchImpl: nonOk.fetchImpl })).toBeUndefined()

    for (const body of [null, "nope", [], {}]) {
      const malformed = fakeFetch(body)
      expect(await checkForUpdate({ current: "0.3.0", fetchImpl: malformed.fetchImpl })).toBeUndefined()
    }

    const throwing: FetchLike = async () => {
      throw new Error("offline")
    }
    expect(await checkForUpdate({ current: "0.3.0", fetchImpl: throwing })).toBeUndefined()
  })
})

describe("createUpdateChecker", () => {
  test("runs the check at most once and reuses its result", async () => {
    let calls = 0
    const result = { current: "0.3.0", latest: "0.4.0", releaseUrl: "https://example.test/release" }
    const checker = createUpdateChecker(async () => {
      calls += 1
      return result
    })
    expect(await checker()).toEqual(result)
    expect(await checker()).toBe(result)
    expect(calls).toBe(1)
  })

  test("caches an unavailable result too", async () => {
    let calls = 0
    const checker = createUpdateChecker(async () => {
      calls += 1
      return undefined
    })
    expect(await checker()).toBeUndefined()
    expect(await checker()).toBeUndefined()
    expect(calls).toBe(1)
  })
})

describe("updatePromptMessage", () => {
  test("includes versions, what the updater does, and release link", () => {
    const message = updatePromptMessage({
      current: "0.3.0",
      latest: "0.4.0",
      releaseUrl: "https://example.test/release",
    })
    expect(message).toContain("v0.4.0")
    expect(message).toContain("v0.3.0")
    expect(message).toContain("Update now?")
    expect(message).toContain("SHA-256 hash")
    expect(message).toContain("plugin files are replaced")
    expect(message).toContain("https://example.test/release")
  })

  test("omits the release link when none is given", () => {
    const message = updatePromptMessage({ current: "0.3.0", latest: "0.4.0" })
    expect(message).not.toContain("Release notes:")
  })
})
