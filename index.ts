import { Plugin } from "@opencode/plugin"
import { spawn } from "node:child_process"
import { createCaffeinateManager, DEFAULT_GRACE_MS, type CaffeinateChild, type CaffeinateManager } from "./manager.ts"

// The plugin is instantiated once per location inside the same server process.
// Keep one manager on globalThis so all locations share one caffeinate process
// and tracking state survives a plugin reload.
const MANAGER_KEY = Symbol.for("opencode.caffeinate.manager")

const CAFFEINATE = "/usr/bin/caffeinate"

// -i: prevent idle system sleep, -m: prevent disk idle sleep, -s: prevent system
// sleep while on AC power. Display sleep is left alone (-d not set).
const CAFFEINATE_FLAGS = ["-i", "-m", "-s"]

// -w ties the assertion to this process: if OpenCode dies without running
// cleanup, caffeinate releases the assertion as soon as the process exits.
function spawnCaffeinate(): CaffeinateChild {
  return spawn(CAFFEINATE, [...CAFFEINATE_FLAGS, "-w", String(process.pid)], {
    stdio: "ignore",
  })
}

function getManager(): CaffeinateManager {
  const holder = globalThis as unknown as Record<symbol, CaffeinateManager | undefined>
  let manager = holder[MANAGER_KEY]
  if (!manager) {
    manager = createCaffeinateManager({
      spawn: spawnCaffeinate,
      onError: (error) => console.error("[opencode-caffeinate]", error),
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
  id: "opencode-caffeinate",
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
        if (!controller.signal.aborted) console.error("[opencode-caffeinate] event stream failed", error)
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
