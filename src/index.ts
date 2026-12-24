import { Plugin } from "@opencode/plugin"
import { spawnInhibitor } from "./inhibitor.ts"
import { createInhibitorManager, DEFAULT_GRACE_MS, type InhibitorManager } from "./manager.ts"

// The plugin is instantiated once per location inside the same server process.
// Keep one manager on globalThis so all locations share one sleep-inhibitor
// process and tracking state survives a plugin reload.
const MANAGER_KEY = Symbol.for("opencode.session-caffeinate.manager")

function getManager(): InhibitorManager {
  const holder = globalThis as unknown as Record<symbol, InhibitorManager | undefined>
  let manager = holder[MANAGER_KEY]
  if (!manager) {
    manager = createInhibitorManager({
      spawn: () => spawnInhibitor(),
      onError: (error) => console.error("[session-caffeinate]", error),
    })
    holder[MANAGER_KEY] = manager
  }
  return manager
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

    void (async () => {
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
    })()

    return () => {
      unsubscribe()
      // Keep the old event stream open briefly so a plugin reload does not
      // drop events before the replacement instance's stream connects.
      const timer = setTimeout(() => controller.abort(), DEFAULT_GRACE_MS)
      timer.unref?.()
    }
  },
})
