// Reads the local OpenCode service registration so the plugin can ask which
// sessions are active. This lets a freshly loaded plugin instance pick up tasks
// that started before it subscribed to the event stream, and retries starting
// the sleep inhibitor if the event stream missed something.

import { readFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"

export interface ServiceInfo {
  url: string
  pid?: number
  password?: string
}

export function defaultServiceInfoPath(
  env: NodeJS.ProcessEnv = process.env,
  home: string = os.homedir(),
): string {
  const stateDir = env.XDG_STATE_HOME
    ? path.join(env.XDG_STATE_HOME, "opencode")
    : path.join(home, ".local", "state", "opencode")
  return path.join(stateDir, "service.json")
}

export function parseServiceInfo(value: unknown): ServiceInfo | undefined {
  if (!value || typeof value !== "object") return undefined
  const record = value as Record<string, unknown>
  if (typeof record.url !== "string" || record.url.length === 0) return undefined
  return {
    url: record.url,
    pid: typeof record.pid === "number" ? record.pid : undefined,
    password: typeof record.password === "string" ? record.password : undefined,
  }
}

export async function loadServiceInfo(servicePath: string = defaultServiceInfoPath()): Promise<ServiceInfo | undefined> {
  try {
    return parseServiceInfo(JSON.parse(await readFile(servicePath, "utf8")))
  } catch {
    return undefined
  }
}

export function basicAuthHeader(password: string): string {
  return `Basic ${Buffer.from(`opencode:${password}`).toString("base64")}`
}

export type FetchLike = (
  input: string,
  init: { headers: Record<string, string>; signal?: AbortSignal },
) => Promise<{ ok: boolean; json(): Promise<unknown> }>

export interface ActiveSessionOptions {
  servicePath?: string
  pid?: number
  signal?: AbortSignal
  fetchImpl?: FetchLike
}

export async function fetchActiveSessionIDs(options: ActiveSessionOptions = {}): Promise<string[] | undefined> {
  const info = await loadServiceInfo(options.servicePath)
  if (!info?.password) return undefined
  const pid = options.pid ?? process.pid
  if (info.pid !== undefined && info.pid !== pid) return undefined

  const fetchImpl = options.fetchImpl ?? fetch
  try {
    const response = await fetchImpl(new URL("/api/session/active", info.url).toString(), {
      headers: { Authorization: basicAuthHeader(info.password) },
      signal: options.signal,
    })
    if (!response.ok) return undefined
    const body: unknown = await response.json()
    const data = body && typeof body === "object" ? (body as { data?: unknown }).data : undefined
    if (!data || typeof data !== "object" || Array.isArray(data)) return undefined
    return Object.entries(data as Record<string, unknown>)
      .filter(([, status]) => {
        return status !== null && typeof status === "object" && (status as { type?: unknown }).type === "running"
      })
      .map(([sessionID]) => sessionID)
  } catch {
    return undefined
  }
}
