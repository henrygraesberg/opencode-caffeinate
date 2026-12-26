import { updatePromptMessage } from "./update.ts"

export interface UpdateRpcClient {
  status(input: object, options?: { location?: unknown }): Promise<unknown>
}

export interface UpdateInfo {
  current: string
  latest: string
  releaseUrl?: string
  sha256?: string
}

export interface OfferUpdateOptions {
  rpc: UpdateRpcClient
  location?: unknown
  confirm: (title: string, message: string) => Promise<boolean | undefined>
  update: (update: UpdateInfo) => Promise<void>
  onUpdateError?: (error: unknown) => void
  retryDelayMs?: number
  maxAttempts?: number
}

export type OfferUpdateResult = "no-update" | "declined" | "updated" | "failed"

const RETRY_DELAY_MS = 250
const MAX_ATTEMPTS = 20

interface UpdateStatus {
  available?: unknown
  current?: unknown
  latest?: unknown
  releaseUrl?: unknown
  sha256?: unknown
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms)
    timer.unref?.()
  })
}

export async function offerUpdate(options: OfferUpdateOptions): Promise<OfferUpdateResult> {
  const { rpc, location, confirm, update } = options
  const retryDelayMs = options.retryDelayMs ?? RETRY_DELAY_MS
  const maxAttempts = options.maxAttempts ?? MAX_ATTEMPTS

  let status: UpdateStatus | undefined
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      status = (await rpc.status({}, { location })) as UpdateStatus
      break
    } catch {
      if (attempt + 1 < maxAttempts) await sleep(retryDelayMs)
    }
  }
  if (status?.available !== true) return "no-update"
  if (typeof status.current !== "string" || typeof status.latest !== "string") return "no-update"

  const releaseUrl = typeof status.releaseUrl === "string" ? status.releaseUrl : undefined
  const sha256 = typeof status.sha256 === "string" ? status.sha256 : undefined
  const info: UpdateInfo = { current: status.current, latest: status.latest, releaseUrl, sha256 }

  let confirmed: boolean | undefined
  try {
    confirmed = await confirm("Update session-caffeinate?", updatePromptMessage(info))
  } catch {
    return "declined"
  }
  if (confirmed !== true) return "declined"

  try {
    await update(info)
    return "updated"
  } catch (error) {
    options.onUpdateError?.(error)
    return "failed"
  }
}
