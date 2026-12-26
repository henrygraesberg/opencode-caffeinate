// Downloads the latest GitHub release asset and replaces the installed plugin
// files in place. Used by the TUI update dialog.

import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import { copyFile, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { promisify } from "node:util"

export const RELEASE_ASSET_URL =
  "https://github.com/henrygraesberg/opencode-caffeinate/releases/latest/download/session-caffeinate.tar.gz"

// Dependency-safe copy order: new dependencies are written before the files
// that import them, and index.ts (the server entry point) is replaced last so
// the watcher reloads a complete set of files.
export const PLUGIN_FILES = [
  "version.ts",
  "inhibitor.ts",
  "tracker.ts",
  "manager.ts",
  "service.ts",
  "update.ts",
  "rpc.ts",
  "updater.ts",
  "tui-update.ts",
  "tui.ts",
  "index.ts",
] as const

export type UpdateFetch = (
  input: string,
  init?: { signal?: AbortSignal },
) => Promise<{ ok: boolean; status?: number; arrayBuffer(): Promise<ArrayBuffer> }>

export interface ApplyUpdateOptions {
  installDir: string
  expectedSha256: string
  assetUrl?: string
  expectedVersion?: string
  fetchImpl?: UpdateFetch
  extract?: (archivePath: string, destination: string) => Promise<void>
  signal?: AbortSignal
}

const execFileAsync = promisify(execFile)

async function extractWithTar(archivePath: string, destination: string): Promise<void> {
  await execFileAsync("tar", ["-xzf", archivePath, "-C", destination], { maxBuffer: 10 * 1024 * 1024 })
}

export function parseStagedVersion(source: string): string | undefined {
  const match = /PLUGIN_VERSION\s*=\s*"([^"]+)"/.exec(source)
  return match?.[1]
}

export async function applyUpdate(options: ApplyUpdateOptions): Promise<{ version: string }> {
  const expectedSha256 = options.expectedSha256.trim().toLowerCase()
  if (!/^[0-9a-f]{64}$/.test(expectedSha256)) {
    throw new Error("release notes do not include a valid SHA-256 hash for session-caffeinate.tar.gz")
  }

  const fetchImpl: UpdateFetch = options.fetchImpl ?? fetch
  const extract = options.extract ?? extractWithTar
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "session-caffeinate-update-"))
  try {
    const response = await fetchImpl(options.assetUrl ?? RELEASE_ASSET_URL, {
      signal: options.signal ?? AbortSignal.timeout(30000),
    })
    if (!response.ok) throw new Error(`release download failed with HTTP ${response.status ?? "error"}`)

    const archive = Buffer.from(await response.arrayBuffer())
    const actualSha256 = createHash("sha256").update(archive).digest("hex")
    if (actualSha256 !== expectedSha256) {
      throw new Error(`SHA-256 mismatch for release archive: expected ${expectedSha256}, got ${actualSha256}`)
    }

    const archivePath = path.join(tempDir, "session-caffeinate.tar.gz")
    await writeFile(archivePath, archive)

    const stagingDir = path.join(tempDir, "staging")
    await mkdir(stagingDir, { recursive: true })
    await extract(archivePath, stagingDir)

    for (const file of PLUGIN_FILES) {
      const info = await stat(path.join(stagingDir, file)).catch(() => undefined)
      if (!info?.isFile()) throw new Error(`release archive is missing ${file}`)
    }

    const versionSource = await readFile(path.join(stagingDir, "version.ts"), "utf8")
    const version = parseStagedVersion(versionSource)
    if (!version) throw new Error("release archive has an invalid version.ts")
    if (options.expectedVersion && version !== options.expectedVersion) {
      throw new Error(`release archive contains v${version}, expected v${options.expectedVersion}`)
    }

    await mkdir(options.installDir, { recursive: true })
    for (const file of PLUGIN_FILES) {
      await copyFile(path.join(stagingDir, file), path.join(options.installDir, file))
    }
    return { version }
  } finally {
    await rm(tempDir, { recursive: true, force: true })
  }
}
