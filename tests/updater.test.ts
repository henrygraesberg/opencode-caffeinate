import { describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { applyUpdate, parseStagedVersion, PLUGIN_FILES, RELEASE_ASSET_URL, type UpdateFetch } from "../src/updater.ts"

function tempDir() {
  return mkdtempSync(path.join(os.tmpdir(), "session-caffeinate-updater-test-"))
}

function sha256(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex")
}

function releaseFiles(version = "0.4.0", overrides: Record<string, string | undefined> = {}) {
  const files: Record<string, string> = {}
  for (const file of PLUGIN_FILES) {
    files[file] =
      file === "version.ts" ? `export const PLUGIN_VERSION = "${version}"\n` : `// release ${version}: ${file}\n`
  }
  for (const [file, content] of Object.entries(overrides)) {
    if (content === undefined) delete files[file]
    else files[file] = content
  }
  return files
}

function buildArchive(files: Record<string, string>): Buffer {
  const dir = tempDir()
  try {
    for (const [file, content] of Object.entries(files)) writeFileSync(path.join(dir, file), content)
    const archivePath = path.join(dir, "session-caffeinate.tar.gz")
    execFileSync("tar", ["-czf", archivePath, "-C", dir, ...Object.keys(files)])
    return readFileSync(archivePath)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function archiveFetch(archive: Buffer, status = 200, ok = status >= 200 && status < 300) {
  const calls: { url: string; signal?: AbortSignal }[] = []
  const fetchImpl: UpdateFetch = async (url, init) => {
    calls.push({ url, signal: init?.signal })
    return { ok, status, arrayBuffer: async () => new Uint8Array(archive).buffer }
  }
  return { fetchImpl, calls }
}

function installFixture(): string {
  const dir = tempDir()
  for (const file of PLUGIN_FILES) {
    writeFileSync(path.join(dir, file), `// old: ${file}\n`)
  }
  return dir
}

describe("parseStagedVersion", () => {
  test("extracts PLUGIN_VERSION from version.ts source", () => {
    expect(parseStagedVersion('export const PLUGIN_VERSION = "0.4.0"\n')).toBe("0.4.0")
    expect(parseStagedVersion("export const PLUGIN_VERSION = '0.4.0'")).toBeUndefined()
    expect(parseStagedVersion("nothing here")).toBeUndefined()
  })
})

describe("applyUpdate", () => {
  test("verifies the hash, extracts the release archive, and replaces plugin files", async () => {
    const installDir = installFixture()
    const files = releaseFiles("0.4.0")
    const archive = buildArchive(files)
    const { fetchImpl, calls } = archiveFetch(archive)
    try {
      const result = await applyUpdate({
        installDir,
        expectedVersion: "0.4.0",
        expectedSha256: sha256(archive),
        fetchImpl,
      })
      expect(result).toEqual({ version: "0.4.0" })
      expect(calls).toHaveLength(1)
      expect(calls[0].url).toBe(RELEASE_ASSET_URL)
      expect(calls[0].signal).toBeDefined()
      for (const file of PLUGIN_FILES) {
        expect(readFileSync(path.join(installDir, file), "utf8")).toBe(files[file])
      }
    } finally {
      rmSync(installDir, { recursive: true, force: true })
    }
  })

  test("accepts an uppercase expected hash", async () => {
    const installDir = installFixture()
    const archive = buildArchive(releaseFiles("0.4.0"))
    const { fetchImpl } = archiveFetch(archive)
    try {
      const result = await applyUpdate({
        installDir,
        expectedVersion: "0.4.0",
        expectedSha256: sha256(archive).toUpperCase(),
        fetchImpl,
      })
      expect(result.version).toBe("0.4.0")
    } finally {
      rmSync(installDir, { recursive: true, force: true })
    }
  })

  test("rejects a SHA-256 mismatch before extracting anything", async () => {
    const installDir = installFixture()
    const archive = buildArchive(releaseFiles("0.4.0"))
    const { fetchImpl } = archiveFetch(archive)
    let extracted = false
    try {
      await expect(
        applyUpdate({
          installDir,
          expectedVersion: "0.4.0",
          expectedSha256: "0".repeat(64),
          fetchImpl,
          extract: async () => {
            extracted = true
          },
        }),
      ).rejects.toThrow("SHA-256 mismatch")
      expect(extracted).toBe(false)
      expect(readFileSync(path.join(installDir, "index.ts"), "utf8")).toBe("// old: index.ts\n")
    } finally {
      rmSync(installDir, { recursive: true, force: true })
    }
  })

  test("requires a valid expected SHA-256 hash before downloading", async () => {
    const installDir = installFixture()
    const archive = buildArchive(releaseFiles("0.4.0"))
    const { fetchImpl, calls } = archiveFetch(archive)
    try {
      for (const expectedSha256 of ["", "not-a-hash", "0".repeat(63)]) {
        await expect(applyUpdate({ installDir, expectedSha256, fetchImpl })).rejects.toThrow("valid SHA-256")
      }
      expect(calls).toHaveLength(0)
      expect(readFileSync(path.join(installDir, "index.ts"), "utf8")).toBe("// old: index.ts\n")
    } finally {
      rmSync(installDir, { recursive: true, force: true })
    }
  })

  test("supports a custom asset URL", async () => {
    const installDir = installFixture()
    const archive = buildArchive(releaseFiles("0.4.0"))
    const { fetchImpl, calls } = archiveFetch(archive)
    try {
      await applyUpdate({
        installDir,
        expectedVersion: "0.4.0",
        expectedSha256: sha256(archive),
        assetUrl: "https://example.test/session-caffeinate.tar.gz",
        fetchImpl,
      })
      expect(calls[0].url).toBe("https://example.test/session-caffeinate.tar.gz")
    } finally {
      rmSync(installDir, { recursive: true, force: true })
    }
  })

  test("does not touch the install when the download fails", async () => {
    const installDir = installFixture()
    const archive = buildArchive(releaseFiles("0.4.0"))
    const { fetchImpl } = archiveFetch(archive, 404, false)
    try {
      await expect(
        applyUpdate({ installDir, expectedVersion: "0.4.0", expectedSha256: sha256(archive), fetchImpl }),
      ).rejects.toThrow("HTTP 404")
      expect(readFileSync(path.join(installDir, "index.ts"), "utf8")).toBe("// old: index.ts\n")
    } finally {
      rmSync(installDir, { recursive: true, force: true })
    }
  })

  test("does not touch the install when a file is missing from the archive", async () => {
    const installDir = installFixture()
    const archive = buildArchive(releaseFiles("0.4.0", { "tracker.ts": undefined }))
    const { fetchImpl } = archiveFetch(archive)
    try {
      await expect(
        applyUpdate({ installDir, expectedVersion: "0.4.0", expectedSha256: sha256(archive), fetchImpl }),
      ).rejects.toThrow("release archive is missing tracker.ts")
      expect(readFileSync(path.join(installDir, "index.ts"), "utf8")).toBe("// old: index.ts\n")
    } finally {
      rmSync(installDir, { recursive: true, force: true })
    }
  })

  test("does not touch the install when the archive version does not match", async () => {
    const installDir = installFixture()
    const archive = buildArchive(releaseFiles("0.4.1"))
    const { fetchImpl } = archiveFetch(archive)
    try {
      await expect(
        applyUpdate({ installDir, expectedVersion: "0.4.0", expectedSha256: sha256(archive), fetchImpl }),
      ).rejects.toThrow("release archive contains v0.4.1, expected v0.4.0")
      expect(readFileSync(path.join(installDir, "index.ts"), "utf8")).toBe("// old: index.ts\n")
    } finally {
      rmSync(installDir, { recursive: true, force: true })
    }
  })

  test("rejects an archive with an invalid version.ts", async () => {
    const installDir = installFixture()
    const archive = buildArchive(releaseFiles("0.4.0", { "version.ts": "export const SOMETHING = 1\n" }))
    const { fetchImpl } = archiveFetch(archive)
    try {
      await expect(
        applyUpdate({ installDir, expectedVersion: "0.4.0", expectedSha256: sha256(archive), fetchImpl }),
      ).rejects.toThrow("invalid version.ts")
      expect(readFileSync(path.join(installDir, "index.ts"), "utf8")).toBe("// old: index.ts\n")
    } finally {
      rmSync(installDir, { recursive: true, force: true })
    }
  })

  test("surfaces extraction failures without touching the install", async () => {
    const installDir = installFixture()
    const archive = buildArchive(releaseFiles("0.4.0"))
    const { fetchImpl } = archiveFetch(archive)
    const extract = async () => {
      throw new Error("tar failed")
    }
    try {
      await expect(
        applyUpdate({ installDir, expectedVersion: "0.4.0", expectedSha256: sha256(archive), fetchImpl, extract }),
      ).rejects.toThrow("tar failed")
      expect(readFileSync(path.join(installDir, "index.ts"), "utf8")).toBe("// old: index.ts\n")
    } finally {
      rmSync(installDir, { recursive: true, force: true })
    }
  })
})
