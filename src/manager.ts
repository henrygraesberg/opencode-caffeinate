// Owns the single sleep-inhibitor child process. It starts when the first
// session or job begins doing work and stops once all of them have finished.
//
// The manager is shared by every plugin instance in an OpenCode server process
// (one instance is loaded per location), so state lives behind a refcounted
// subscribe()/unsubscribe() pair. When the last subscriber leaves, a short grace
// period keeps the process and its tracking state alive across plugin reloads; if
// nobody resubscribes, state is dropped and the inhibitor is stopped.
//
// Events are the primary source of truth. When `discover` is provided, the
// manager also reconciles against OpenCode's active session snapshot right after
// subscribing and periodically. That lets a freshly loaded plugin instance pick
// up tasks that started before it subscribed (for example after a plugin reload
// or reinstall mid-session) and retries starting the inhibitor if it stopped.

import type { InhibitorChild } from "./inhibitor.ts"
import { createActivityTracker, toActivityEvent, type CaffeinateEvent } from "./tracker.ts"

export interface Timers {
  setTimeout(callback: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
}

export interface InhibitorManagerOptions {
  spawn: () => InhibitorChild
  /** Snapshot of currently running session IDs, or undefined when unavailable. */
  discover?: (signal?: AbortSignal) => Promise<readonly string[] | undefined>
  /** How often to reconcile against discover() while subscribed. */
  pollMs?: number
  /** How long to wait before stopping after work finishes or the last subscriber leaves. */
  graceMs?: number
  timers?: Timers
  onError?: (error: unknown) => void
}

export interface InhibitorManager {
  /** Register a plugin instance; returns an idempotent unsubscribe function. */
  subscribe(): () => void
  handleEvent(event: CaffeinateEvent): void
}

export const DEFAULT_GRACE_MS = 1500
export const DEFAULT_POLL_MS = 15000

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

export function createInhibitorManager(options: InhibitorManagerOptions): InhibitorManager {
  const timers = options.timers ?? defaultTimers
  const graceMs = options.graceMs ?? DEFAULT_GRACE_MS
  const pollMs = options.pollMs ?? DEFAULT_POLL_MS
  const tracker = createActivityTracker()
  const report = (error: unknown) => options.onError?.(error)

  let subscribers = 0
  let child: InhibitorChild | undefined
  let stopTimer: unknown
  let sessionVersion = 0
  let discoveryGeneration = 0
  let discoveryTimer: unknown
  let discoveryController: AbortController | undefined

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
    let spawned: InhibitorChild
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

  const stopDiscovery = () => {
    discoveryGeneration += 1
    if (discoveryTimer !== undefined) {
      timers.clearTimeout(discoveryTimer)
      discoveryTimer = undefined
    }
    discoveryController?.abort()
    discoveryController = undefined
  }

  const startDiscovery = () => {
    if (!options.discover) return
    const discover = options.discover
    const generation = discoveryGeneration

    const poll = async () => {
      if (generation !== discoveryGeneration || subscribers === 0) return
      const controller = new AbortController()
      discoveryController = controller
      const version = sessionVersion
      let ids: readonly string[] | undefined
      try {
        ids = await discover(controller.signal)
      } catch {
        // Discovery is best-effort; events remain the primary source of truth.
      } finally {
        if (discoveryController === controller) discoveryController = undefined
      }
      if (generation !== discoveryGeneration || subscribers === 0) return
      if (ids) {
        if (version === sessionVersion) tracker.replaceSessions(ids)
        else tracker.addSessions(ids)
      }
      reconcile()
      if (generation !== discoveryGeneration || subscribers === 0) return
      discoveryTimer = timers.setTimeout(() => {
        discoveryTimer = undefined
        void poll()
      }, pollMs)
    }

    void poll()
  }

  const subscribe = () => {
    const first = subscribers === 0
    subscribers += 1
    clearStopTimer()
    reconcile()
    if (first) {
      discoveryGeneration += 1
      startDiscovery()
    }

    let closed = false
    return () => {
      if (closed) return
      closed = true
      subscribers -= 1
      if (subscribers > 0) return
      stopDiscovery()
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
    if (activity.type !== "job.updated") sessionVersion += 1
    tracker.apply(activity)
    if (subscribers === 0) return
    reconcile()
  }

  return { subscribe, handleEvent }
}
