// Owns the single caffeinate child process. It starts when the first session or
// job begins doing work and stops once all of them have finished.
//
// The manager is shared by every plugin instance in an OpenCode server process
// (one instance is loaded per location), so state lives behind a refcounted
// subscribe()/unsubscribe() pair. When the last subscriber leaves, a short grace
// period keeps the process and its tracking state alive across plugin reloads; if
// nobody resubscribes, state is dropped and caffeinate is stopped.

import { createActivityTracker, toActivityEvent, type CaffeinateEvent } from "./tracker.ts"

export interface CaffeinateChild {
  kill(signal?: NodeJS.Signals | number): unknown
  unref?(): void
  once?(event: "exit" | "error", listener: (...args: any[]) => void): unknown
}

export interface Timers {
  setTimeout(callback: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
}

export interface CaffeinateManagerOptions {
  spawn: () => CaffeinateChild
  /** How long to wait before stopping after work finishes or the last subscriber leaves. */
  graceMs?: number
  timers?: Timers
  onError?: (error: unknown) => void
}

export interface CaffeinateManager {
  /** Register a plugin instance; returns an idempotent unsubscribe function. */
  subscribe(): () => void
  handleEvent(event: CaffeinateEvent): void
}

export const DEFAULT_GRACE_MS = 1500

const defaultTimers: Timers = {
  setTimeout(callback, ms) {
    const handle = setTimeout(callback, ms)
    handle.unref?.()
    return handle
  },
  clearTimeout(handle) {
    clearTimeout(handle as ReturnType<typeof setTimeout>)
  },
}

export function createCaffeinateManager(options: CaffeinateManagerOptions): CaffeinateManager {
  const timers = options.timers ?? defaultTimers
  const graceMs = options.graceMs ?? DEFAULT_GRACE_MS
  const tracker = createActivityTracker()
  const report = (error: unknown) => options.onError?.(error)

  let subscribers = 0
  let child: CaffeinateChild | undefined
  let stopTimer: unknown

  const clearStopTimer = () => {
    if (stopTimer === undefined) return
    timers.clearTimeout(stopTimer)
    stopTimer = undefined
  }

  const killChild = () => {
    const current = child
    child = undefined
    if (!current) return
    try {
      current.kill()
    } catch (error) {
      report(error)
    }
  }

  const startChild = () => {
    if (child) return
    let spawned: CaffeinateChild
    try {
      spawned = options.spawn()
    } catch (error) {
      report(error)
      return
    }
    child = spawned
    try {
      spawned.unref?.()
    } catch (error) {
      report(error)
    }
    spawned.once?.("error", (error) => {
      if (child === spawned) child = undefined
      report(error)
    })
    spawned.once?.("exit", () => {
      if (child === spawned) child = undefined
    })
  }

  const scheduleStop = () => {
    if (stopTimer !== undefined) return
    stopTimer = timers.setTimeout(() => {
      stopTimer = undefined
      if (subscribers === 0) {
        tracker.clear()
        killChild()
      } else if (!tracker.active) {
        killChild()
      }
    }, graceMs)
  }

  const reconcile = () => {
    if (tracker.active) {
      clearStopTimer()
      startChild()
    } else if (child) {
      scheduleStop()
    } else {
      clearStopTimer()
    }
  }

  const subscribe = () => {
    subscribers += 1
    clearStopTimer()
    reconcile()

    let closed = false
    return () => {
      if (closed) return
      closed = true
      subscribers -= 1
      if (subscribers > 0) return
      if (child || tracker.active) scheduleStop()
    }
  }

  const handleEvent = (event: CaffeinateEvent) => {
    // After the last subscriber's grace period, tracking state is gone and
    // events are ignored. Between unsubscribe and that deadline (a plugin
    // reload), keep updating state but let the pending stop timer decide.
    if (subscribers === 0 && stopTimer === undefined) return
    const activity = toActivityEvent(event)
    if (!activity) return
    tracker.apply(activity)
    if (subscribers === 0) return
    reconcile()
  }

  return { subscribe, handleEvent }
}
