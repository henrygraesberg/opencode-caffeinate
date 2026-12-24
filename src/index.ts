import { Plugin } from "@opencode/plugin"
import { spawnInhibitor } from "./inhibitor.ts"
import { createInhibitorManager, DEFAULT_GRACE_MS, type InhibitorManager } from "./manager.ts"
import { UpdateRpc } from "./rpc.ts"
import { fetchActiveSessionIDs } from "./service.ts"
import { getUpdateCheck, updateStatus } from "./update.ts"

// The plugin is instantiated once per location inside the same server process.
// Keep one manager on globalThis so all locations share one sleep-inhibitor
// process and tracking state survives a plugin reload.
const MANAGER_KEY = Symbol.for("opencode.session-caffeinate.manager.v2")
const RETRY_DELAY_MS = 1000

function getManager(): InhibitorManager {
  const holder = globalThis as unknown as Record<symbol, InhibitorManager | undefined>
  let manager = holder[MANAGER_KEY]
  if (!manager) {
    manager = createInhibitorManager({
      spawn: () => spawnInhibitor(),
      discover: (signal) => fetchActiveSessionIDs({ signal }),
      onError: (error) => console.error("[session-caffeinate]", error),
    })
    holder[MANAGER_KEY] = manager
  }
  return manager
}

function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve()
      return
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    const finish = () => {
      if (timer !== undefined) clearTimeout(timer)
      signal.removeEventListener("abort", finish)
      resolve()
    }
    timer = setTimeout(finish, ms)
    timer.unref?.()
    signal.addEventListener("abort", finish, { once: true })
  })
}

const EVENT_TYPES = [
  "session.execution.started",
  "session.execution.succeeded",
  "session.execution.failed",
  "session.execution.interrupted",
  "session.deleted",
  "experimental.job.updated",
] as const

export default Plugin.define({
  id: "session-caffeinate",
  async setup(ctx) {
    const manager = getManager()
    const unsubscribe = manager.subscribe()
    const controller = new AbortController()

    // Start the release check once per OpenCode server process. The result is
    // cached so the TUI can ask for it without making another network request.
    void getUpdateCheck()

    void (async () => {
      while (!controller.signal.aborted) {
        try {
          for await (const event of ctx.event.subscribe({
            types: [...EVENT_TYPES],
            signal: controller.signal,
          })) {
            manager.handleEvent(event)
          }
        } catch (error) {
          if (!controller.signal.aborted) console.error("[session-caffeinate] event stream failed", error)
        }
        if (controller.signal.aborted) break
        await wait(RETRY_DELAY_MS, controller.signal)
      }
    })()

    let rpc: { dispose(): Promise<void> } | undefined
    try {
      rpc = await ctx.rpc.register(UpdateRpc, {
        status: async () => updateStatus(),
      })
    } catch (error) {
      console.error("[session-caffeinate] failed to register update RPC", error)
    }

    return () => {
      unsubscribe()
      if (rpc) void rpc.dispose()
      // Keep the old event stream open briefly so a plugin reload does not
      // drop events before the replacement instance's stream connects.
      const timer = setTimeout(() => controller.abort(), DEFAULT_GRACE_MS)
      timer.unref?.()
    }
  },
})
