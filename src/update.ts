// Checks GitHub for a newer release once when the OpenCode server starts (the
// first time the plugin loads in a server process). The result is cached on
// globalThis so location plugin instances, reloads, and TUI queries share one
// request and never touch the network again until the server restarts.

import { PLUGIN_VERSION } from "./version.ts"

export const LATEST_RELEASE_API_URL = "https://api.github.com/repos/henrygraesberg/opencode-caffeinate/releases/latest"
export const RELEASES_URL = "https://github.com/henrygraesberg/opencode-caffeinate/releases/latest"

export interface UpdateAvailable {
  current: string
  latest: string
  releaseUrl: string
  sha256?: string
}

export interface UpdateStatus {
  available: boolean
  current: string
  latest?: string
  releaseUrl?: string
  sha256?: string
}

export interface CheckUpdateOptions {
  current?: string
  apiUrl?: string
  fetchImpl?: FetchLike
  signal?: AbortSignal
}

export type FetchLike = (
  input: string,
  init: { headers: Record<string, string>; signal?: AbortSignal },
) => Promise<{ ok: boolean; json(): Promise<unknown> }>

// Release notes include the release archive hash as `<sha256>  session-caffeinate.tar.gz`.
export function parseSha256FromReleaseBody(body: unknown): string | undefined {
  if (typeof body !== "string") return undefined
  const match = /\b([0-9a-fA-F]{64})\s+session-caffeinate\.tar\.gz\b/.exec(body)
  return match ? match[1].toLowerCase() : undefined
}

export function parseVersion(value: string): [number, number, number] | undefined {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(value.trim())
  if (!match) return undefined
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

export function isNewerVersion(current: string, latest: string): boolean {
  const currentParts = parseVersion(current)
  const latestParts = parseVersion(latest)
  if (!currentParts || !latestParts) return false
  for (let index = 0; index < 3; index += 1) {
    if (latestParts[index] !== currentParts[index]) return latestParts[index] > currentParts[index]
  }
  return false
}

export async function checkForUpdate(options: CheckUpdateOptions = {}): Promise<UpdateAvailable | undefined> {
  const current = options.current ?? PLUGIN_VERSION
  const fetchImpl = options.fetchImpl ?? fetch
  const signal = options.signal ?? AbortSignal.timeout(5000)
  try {
    const response = await fetchImpl(options.apiUrl ?? LATEST_RELEASE_API_URL, {
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": `opencode-caffeinate/${current}`,
      },
      signal,
    })
    if (!response.ok) return undefined
    const body: unknown = await response.json()
    const record = body && typeof body === "object" ? (body as Record<string, unknown>) : undefined
    const tag = typeof record?.tag_name === "string" ? record.tag_name.trim().replace(/^v/, "") : undefined
    if (!tag || !isNewerVersion(current, tag)) return undefined
    const releaseUrl = typeof record?.html_url === "string" ? record.html_url : RELEASES_URL
    const sha256 = parseSha256FromReleaseBody(record?.body)
    return { current, latest: tag, releaseUrl, ...(sha256 ? { sha256 } : {}) }
  } catch {
    return undefined
  }
}

/** Caches one check call; later calls reuse the same promise. */
export function createUpdateChecker(
  check: () => Promise<UpdateAvailable | undefined> = () => checkForUpdate(),
): () => Promise<UpdateAvailable | undefined> {
  let pending: Promise<UpdateAvailable | undefined> | undefined
  return () => {
    pending ??= check()
    return pending
  }
}

const UPDATE_CHECK_KEY = Symbol.for("opencode.session-caffeinate.update-check.v1")

export function getUpdateCheck(): Promise<UpdateAvailable | undefined> {
  const holder = globalThis as unknown as Record<symbol, (() => Promise<UpdateAvailable | undefined>) | undefined>
  let checker = holder[UPDATE_CHECK_KEY]
  if (!checker) {
    checker = createUpdateChecker()
    holder[UPDATE_CHECK_KEY] = checker
  }
  return checker()
}

export async function updateStatus(): Promise<UpdateStatus> {
  const update = await getUpdateCheck()
  if (!update) return { available: false, current: PLUGIN_VERSION }
  return {
    available: true,
    current: update.current,
    latest: update.latest,
    releaseUrl: update.releaseUrl,
    ...(update.sha256 ? { sha256: update.sha256 } : {}),
  }
}

export function updatePromptMessage(update: { current: string; latest: string; releaseUrl?: string }): string {
  const lines = [
    `session-caffeinate v${update.latest} is available (installed: v${update.current}).`,
    "",
    "Update now? The release archive is verified against its SHA-256 hash, then the installed plugin files are replaced and the plugin reloaded.",
  ]
  if (update.releaseUrl) lines.push("", `Release notes: ${update.releaseUrl}`)
  return lines.join("\n")
}
