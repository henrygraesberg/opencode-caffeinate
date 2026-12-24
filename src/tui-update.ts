import { updateNoticeMessage } from "./update.ts"

export interface UpdateRpcClient {
  status(input: any, options?: any): Promise<unknown>
}

export interface UpdateNoticeOptions {
  rpc: UpdateRpcClient
  location?: unknown
  alert: (title: string, message: string) => Promise<void> | void
  retryDelayMs?: number
  maxAttempts?: number
}

const RETRY_DELAY_MS = 250
const MAX_ATTEMPTS = 20

interface UpdateStatus {
  available?: unknown
  current?: unknown
  latest?: unknown
  releaseUrl?: unknown
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms)
    timer.unref?.()
  })
}

export async function notifyUpdateIfAvailable(options: UpdateNoticeOptions): Promise<boolean> {
  const { rpc, location, alert } = options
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
  if (!status || status.available !== true) return false
  if (typeof status.current !== "string" || typeof status.latest !== "string") return false

  const releaseUrl = typeof status.releaseUrl === "string" ? status.releaseUrl : undefined
  try {
    await alert("Update session-caffeinate?", updateNoticeMessage({ current: status.current, latest: status.latest, releaseUrl }))
    return true
  } catch {
    return false
  }
}
