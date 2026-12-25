import { describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import {
  applyUpdate,
  parseStagedVersion,
  PLUGIN_FILES,
  RELEASE_ASSET_URL,
  type UpdateFetch,
} from "../src/updater.ts"

function tempDir() {
  return mkdtempSync(path.join(os.tmpdir(), "session-caffeinate-updater-test-"))
}

function releaseFiles(version = "0.4.0", overrides: Record<string, string | undefined> = {}) {
  const files: Record<string, string> = {}
  for (const file of PLUGIN_FILES) {
    files[file] = file === "version.ts" ? `export const PLUGIN_VERSION = "${version}"\n` : `// release ${version}: ${file}\n`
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
  test("downloads and extracts the release archive, then replaces plugin files", async () => {
    const installDir = installFixture()
    const files = releaseFiles("0.4.0")
    const { fetchImpl, calls } = archiveFetch(buildArchive(files))
    try {
      const result = await applyUpdate({ installDir, expectedVersion: "0.4.0", fetchImpl })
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

  test("supports a custom asset URL", async () => {
    const installDir = installFixture()
    const { fetchImpl, calls } = archiveFetch(buildArchive(releaseFiles("0.4.0")))
    try {
      await applyUpdate({
        installDir,
        expectedVersion: "0.4.0",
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
    const { fetchImpl } = archiveFetch(Buffer.from("not found"), 404, false)
    try {
      await expect(applyUpdate({ installDir, expectedVersion: "0.4.0", fetchImpl })).rejects.toThrow("HTTP 404")
      expect(readFileSync(path.join(installDir, "index.ts"), "utf8")).toBe("// old: index.ts\n")
    } finally {
      rmSync(installDir, { recursive: true, force: true })
    }
  })

  test("does not touch the install when a file is missing from the archive", async () => {
    const installDir = installFixture()
    const { fetchImpl } = archiveFetch(buildArchive(releaseFiles("0.4.0", { "tracker.ts": undefined })))
    try {
      await expect(applyUpdate({ installDir, expectedVersion: "0.4.0", fetchImpl })).rejects.toThrow(
        "release archive is missing tracker.ts",
      )
      expect(readFileSync(path.join(installDir, "index.ts"), "utf8")).toBe("// old: index.ts\n")
    } finally {
      rmSync(installDir, { recursive: true, force: true })
    }
  })

  test("does not touch the install when the archive version does not match", async () => {
    const installDir = installFixture()
    const { fetchImpl } = archiveFetch(buildArchive(releaseFiles("0.4.1")))
    try {
      await expect(applyUpdate({ installDir, expectedVersion: "0.4.0", fetchImpl })).rejects.toThrow(
        "release archive contains v0.4.1, expected v0.4.0",
      )
      expect(readFileSync(path.join(installDir, "index.ts"), "utf8")).toBe("// old: index.ts\n")
    } finally {
      rmSync(installDir, { recursive: true, force: true })
    }
  })

  test("rejects an archive with an invalid version.ts", async () => {
    const installDir = installFixture()
    const { fetchImpl } = archiveFetch(
      buildArchive(releaseFiles("0.4.0", { "version.ts": "export const SOMETHING = 1\n" })),
    )
    try {
      await expect(applyUpdate({ installDir, expectedVersion: "0.4.0", fetchImpl })).rejects.toThrow(
        "invalid version.ts",
      )
      expect(readFileSync(path.join(installDir, "index.ts"), "utf8")).toBe("// old: index.ts\n")
    } finally {
      rmSync(installDir, { recursive: true, force: true })
    }
  })

  test("surfaces extraction failures without touching the install", async () => {
    const installDir = installFixture()
    const { fetchImpl } = archiveFetch(Buffer.from("archive bytes"))
    const extract = async () => {
      throw new Error("tar failed")
    }
    try {
      await expect(applyUpdate({ installDir, expectedVersion: "0.4.0", fetchImpl, extract })).rejects.toThrow(
        "tar failed",
      )
      expect(readFileSync(path.join(installDir, "index.ts"), "utf8")).toBe("// old: index.ts\n")
    } finally {
      rmSync(installDir, { recursive: true, force: true })
    }
  })
})
