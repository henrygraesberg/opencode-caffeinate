import { describe, expect, test } from "bun:test"
import type { InhibitorChild } from "../src/inhibitor.ts"
import { createInhibitorManager, type Timers } from "../src/manager.ts"
import type { CaffeinateEvent } from "../src/tracker.ts"

const GRACE = 1000
const POLL = 5000

const flush = async () => {
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()
}

const started = (sessionID: string): CaffeinateEvent => ({
  type: "session.execution.started",
  data: { sessionID },
})
const finished = (
  type:
    | "session.execution.succeeded"
    | "session.execution.failed"
    | "session.execution.interrupted"
    | "session.deleted",
  sessionID: string,
): CaffeinateEvent => ({ type, data: { sessionID } })
const job = (id: string, status: string): CaffeinateEvent => ({
  type: "experimental.job.updated",
  data: { info: { id, status } },
})

interface FakeChild extends InhibitorChild {
  killed: number
  unrefed: boolean
  emit(event: "exit" | "error", arg?: unknown): void
}

function createFakeChild(): FakeChild {
  const listeners = new Map<string, ((...args: unknown[]) => void)[]>()
  const child: FakeChild = {
    killed: 0,
    unrefed: false,
    kill() {
      child.killed += 1
      return true
    },
    unref() {
      child.unrefed = true
    },
    once(event, listener) {
      const list = listeners.get(event) ?? []
      list.push(listener)
      listeners.set(event, list)
      return child
    },
    emit(event, arg) {
      for (const listener of [...(listeners.get(event) ?? [])]) listener(arg)
    },
  }
  return child
}

function createFakeTimers() {
  let now = 0
  let nextID = 1
  const tasks = new Map<number, { at: number; callback: () => void }>()
  const clock: Timers = {
    setTimeout(callback, ms) {
      const id = nextID++
      tasks.set(id, { at: now + ms, callback })
      return id
    },
    clearTimeout(handle) {
      tasks.delete(handle as number)
    },
  }
  return {
    clock,
    advance(ms: number) {
      const target = now + ms
      for (;;) {
        let next: [number, { at: number; callback: () => void }] | undefined
        for (const entry of tasks) {
          if (entry[1].at <= target && (!next || entry[1].at < next[1].at)) next = entry
        }
        if (!next) break
        tasks.delete(next[0])
        now = next[1].at
        next[1].callback()
      }
      now = target
    },
    pending: () => tasks.size,
  }
}

interface SetupOptions {
  discover?: (signal?: AbortSignal) => Promise<readonly string[] | undefined>
  pollMs?: number
}

function setup(options: SetupOptions = {}) {
  const timers = createFakeTimers()
  const children: FakeChild[] = []
  const errors: unknown[] = []
  const manager = createInhibitorManager({
    graceMs: GRACE,
    pollMs: options.pollMs ?? POLL,
    timers: timers.clock,
    discover: options.discover,
    onError: (error) => errors.push(error),
    spawn: () => {
      const child = createFakeChild()
      children.push(child)
      return child
    },
  })
  return { manager, timers, children, errors }
}

describe("createInhibitorManager", () => {
  test("does nothing while idle", () => {
    const { manager, timers, children } = setup()
    manager.subscribe()
    expect(children).toHaveLength(0)
    expect(timers.pending()).toBe(0)
  })

  test("starts caffeinate when the first session execution starts", () => {
    const { manager, children } = setup()
    manager.subscribe()
    manager.handleEvent(started("ses_a"))

    expect(children).toHaveLength(1)
    expect(children[0].unrefed).toBe(true)
    expect(children[0].killed).toBe(0)
  })

  test("keeps caffeinate running while a session is working", () => {
    const { manager, timers, children } = setup()
    manager.subscribe()
    manager.handleEvent(started("ses_a"))

    timers.advance(GRACE * 100)
    expect(children[0].killed).toBe(0)
  })

  test("stops caffeinate after the grace period once the session succeeds", () => {
    const { manager, timers, children } = setup()
    manager.subscribe()
    manager.handleEvent(started("ses_a"))
    manager.handleEvent(finished("session.execution.succeeded", "ses_a"))

    timers.advance(GRACE - 1)
    expect(children[0].killed).toBe(0)
    timers.advance(1)
    expect(children[0].killed).toBe(1)
  })

  test.each(["session.execution.failed", "session.execution.interrupted", "session.deleted"] as const)(
    "stops caffeinate after %s",
    (type) => {
      const { manager, timers, children } = setup()
      manager.subscribe()
      manager.handleEvent(started("ses_a"))
      manager.handleEvent(finished(type, "ses_a"))

      timers.advance(GRACE)
      expect(children[0].killed).toBe(1)
    },
  )

  test("stays running until every session has finished", () => {
    const { manager, timers, children } = setup()
    manager.subscribe()
    manager.handleEvent(started("ses_a"))
    manager.handleEvent(started("ses_b"))

    manager.handleEvent(finished("session.execution.succeeded", "ses_a"))
    timers.advance(GRACE * 5)
    expect(children[0].killed).toBe(0)

    manager.handleEvent(finished("session.execution.succeeded", "ses_b"))
    timers.advance(GRACE)
    expect(children[0].killed).toBe(1)
  })

  test("spawns only one caffeinate for repeated starts", () => {
    const { manager, children } = setup()
    manager.subscribe()
    manager.handleEvent(started("ses_a"))
    manager.handleEvent(started("ses_a"))
    manager.handleEvent(started("ses_b"))

    expect(children).toHaveLength(1)
  })

  test("ignores finishing events for sessions it never saw start", () => {
    const { manager, timers, children } = setup()
    manager.subscribe()
    manager.handleEvent(started("ses_a"))
    manager.handleEvent(finished("session.execution.succeeded", "ses_other"))

    timers.advance(GRACE * 5)
    expect(children[0].killed).toBe(0)
  })

  test("starts caffeinate for a running background job", () => {
    const { manager, children } = setup()
    manager.subscribe()
    manager.handleEvent(job("sh_1", "running"))

    expect(children).toHaveLength(1)
    expect(children[0].killed).toBe(0)
  })

  test("keeps caffeinate running while a background job outlives its session", () => {
    const { manager, timers, children } = setup()
    manager.subscribe()
    manager.handleEvent(started("ses_a"))
    manager.handleEvent(job("sh_1", "running"))
    manager.handleEvent(finished("session.execution.succeeded", "ses_a"))

    timers.advance(GRACE * 10)
    expect(children[0].killed).toBe(0)

    manager.handleEvent(job("sh_1", "completed"))
    timers.advance(GRACE)
    expect(children[0].killed).toBe(1)
  })

  test.each(["completed", "error", "cancelled"])("stops after the last job is %s", (status) => {
    const { manager, timers, children } = setup()
    manager.subscribe()
    manager.handleEvent(job("sh_1", "running"))
    manager.handleEvent(job("sh_1", status))

    timers.advance(GRACE)
    expect(children[0].killed).toBe(1)
  })

  test("keeps running while another job is still running", () => {
    const { manager, timers, children } = setup()
    manager.subscribe()
    manager.handleEvent(job("sh_1", "running"))
    manager.handleEvent(job("se_1", "running"))
    manager.handleEvent(job("sh_1", "completed"))

    timers.advance(GRACE * 10)
    expect(children[0].killed).toBe(0)

    manager.handleEvent(job("se_1", "completed"))
    timers.advance(GRACE)
    expect(children[0].killed).toBe(1)
  })

  test("new work during the stop grace period cancels the stop", () => {
    const { manager, timers, children } = setup()
    manager.subscribe()
    manager.handleEvent(started("ses_a"))
    manager.handleEvent(finished("session.execution.succeeded", "ses_a"))

    timers.advance(GRACE / 2)
    manager.handleEvent(started("ses_b"))
    timers.advance(GRACE * 10)
    expect(children[0].killed).toBe(0)
    expect(children).toHaveLength(1)

    manager.handleEvent(finished("session.execution.succeeded", "ses_b"))
    timers.advance(GRACE)
    expect(children[0].killed).toBe(1)
  })

  test("starts a fresh caffeinate for the next task after stopping", () => {
    const { manager, timers, children } = setup()
    manager.subscribe()
    manager.handleEvent(started("ses_a"))
    manager.handleEvent(finished("session.execution.succeeded", "ses_a"))
    timers.advance(GRACE)
    expect(children[0].killed).toBe(1)

    manager.handleEvent(started("ses_b"))
    expect(children).toHaveLength(2)
    expect(children[1].killed).toBe(0)
  })

  test("shares one caffeinate across subscribers and stops when the last leaves", () => {
    const { manager, timers, children } = setup()
    const unsubscribeA = manager.subscribe()
    const unsubscribeB = manager.subscribe()
    manager.handleEvent(started("ses_a"))
    expect(children).toHaveLength(1)

    unsubscribeA()
    timers.advance(GRACE * 5)
    expect(children[0].killed).toBe(0)

    unsubscribeB()
    timers.advance(GRACE - 1)
    expect(children[0].killed).toBe(0)
    timers.advance(1)
    expect(children[0].killed).toBe(1)
  })

  test("unsubscribe is idempotent", () => {
    const { manager, timers, children } = setup()
    const unsubscribeA = manager.subscribe()
    manager.subscribe()
    manager.handleEvent(started("ses_a"))

    unsubscribeA()
    unsubscribeA()
    timers.advance(GRACE * 5)
    expect(children[0].killed).toBe(0)
  })

  test("survives a plugin reload: unsubscribe and resubscribe within the grace period", () => {
    const { manager, timers, children } = setup()
    const unsubscribe = manager.subscribe()
    manager.handleEvent(started("ses_a"))

    unsubscribe()
    timers.advance(GRACE - 1)
    manager.subscribe()
    timers.advance(GRACE * 10)

    expect(children).toHaveLength(1)
    expect(children[0].killed).toBe(0)

    manager.handleEvent(finished("session.execution.succeeded", "ses_a"))
    timers.advance(GRACE)
    expect(children[0].killed).toBe(1)
  })

  test("keeps applying events during the reload grace period", () => {
    const { manager, timers, children } = setup()
    const unsubscribe = manager.subscribe()
    manager.handleEvent(started("ses_a"))
    unsubscribe()

    // The old event stream can still deliver events before the replacement connects.
    manager.handleEvent(finished("session.execution.succeeded", "ses_a"))
    manager.subscribe()

    timers.advance(GRACE - 1)
    expect(children[0].killed).toBe(0)
    timers.advance(1)
    expect(children[0].killed).toBe(1)
    expect(children).toHaveLength(1)
  })

  test("does not let events after the last unsubscribe cancel the pending stop", () => {
    const { manager, timers, children } = setup()
    const unsubscribe = manager.subscribe()
    manager.handleEvent(started("ses_a"))
    unsubscribe()

    manager.handleEvent(started("ses_b"))

    timers.advance(GRACE - 1)
    expect(children[0].killed).toBe(0)
    timers.advance(1)
    expect(children[0].killed).toBe(1)
    expect(children).toHaveLength(1)
  })

  test("ignores events once the last subscriber's grace period has elapsed", () => {
    const { manager, timers, children } = setup()
    const unsubscribe = manager.subscribe()
    manager.handleEvent(started("ses_a"))
    unsubscribe()
    timers.advance(GRACE)
    expect(children[0].killed).toBe(1)

    manager.handleEvent(started("ses_b"))
    manager.subscribe()
    expect(children).toHaveLength(1)
  })

  test("drops tracking state after all subscribers have been gone for the grace period", () => {
    const { manager, timers, children } = setup()
    const unsubscribe = manager.subscribe()
    manager.handleEvent(started("ses_a"))

    unsubscribe()
    timers.advance(GRACE)
    expect(children[0].killed).toBe(1)

    manager.subscribe()
    manager.handleEvent(finished("session.execution.succeeded", "ses_a"))
    expect(children).toHaveLength(1)

    manager.handleEvent(started("ses_b"))
    expect(children).toHaveLength(2)
  })

  test("reports spawn failures without throwing and retries on later work", () => {
    const timers = createFakeTimers()
    const errors: unknown[] = []
    const children: FakeChild[] = []
    let fail = true
    const manager = createInhibitorManager({
      graceMs: GRACE,
      timers: timers.clock,
      onError: (error) => errors.push(error),
      spawn: () => {
        if (fail) throw new Error("caffeinate missing")
        const child = createFakeChild()
        children.push(child)
        return child
      },
    })
    manager.subscribe()

    manager.handleEvent(started("ses_a"))
    expect(errors).toHaveLength(1)
    expect(children).toHaveLength(0)

    fail = false
    manager.handleEvent(started("ses_b"))
    expect(children).toHaveLength(1)
    expect(children[0].killed).toBe(0)
  })

  test("recovers when the caffeinate process exits unexpectedly", () => {
    const { manager, timers, children } = setup()
    manager.subscribe()
    manager.handleEvent(started("ses_a"))
    expect(children).toHaveLength(1)

    children[0].emit("exit")

    manager.handleEvent(started("ses_b"))
    expect(children).toHaveLength(2)

    manager.handleEvent(finished("session.execution.succeeded", "ses_a"))
    manager.handleEvent(finished("session.execution.succeeded", "ses_b"))
    timers.advance(GRACE)
    expect(children[1].killed).toBe(1)
    expect(children[0].killed).toBe(0)
  })

  test("reports spawn errors emitted by the child and clears it", () => {
    const timers = createFakeTimers()
    const errors: unknown[] = []
    const children: FakeChild[] = []
    const manager = createInhibitorManager({
      graceMs: GRACE,
      timers: timers.clock,
      onError: (error) => errors.push(error),
      spawn: () => {
        const child = createFakeChild()
        children.push(child)
        return child
      },
    })
    manager.subscribe()
    manager.handleEvent(started("ses_a"))

    children[0].emit("error", new Error("ENOENT"))
    expect(errors).toHaveLength(1)

    manager.handleEvent(started("ses_b"))
    expect(children).toHaveLength(2)
  })
})

describe("active session discovery", () => {
  test("starts caffeinate for sessions already active when subscribing", async () => {
    const { manager, timers, children } = setup({ discover: async () => ["ses_a"] })
    manager.subscribe()
    await flush()
    expect(children).toHaveLength(1)
    expect(children[0].killed).toBe(0)

    manager.handleEvent(finished("session.execution.succeeded", "ses_a"))
    timers.advance(GRACE)
    expect(children[0].killed).toBe(1)
  })

  test("replaces tracked sessions with the discovered snapshot when no events raced", async () => {
    let active: readonly string[] = ["ses_a"]
    const { manager, timers, children } = setup({ discover: async () => active })
    manager.subscribe()
    await flush()
    expect(children).toHaveLength(1)

    active = []
    timers.advance(POLL)
    await flush()
    timers.advance(GRACE)
    expect(children[0].killed).toBe(1)
  })

  test("does not drop a session started while discovery was in flight", async () => {
    let calls = 0
    let resolveFirst: ((ids: readonly string[] | undefined) => void) | undefined
    const { manager, timers, children } = setup({
      discover: () => {
        calls += 1
        if (calls === 1) {
          return new Promise((resolve) => {
            resolveFirst = resolve
          })
        }
        return Promise.resolve([])
      },
    })
    manager.subscribe()
    manager.handleEvent(started("ses_b"))
    expect(children).toHaveLength(1)

    resolveFirst?.([])
    await flush()
    timers.advance(GRACE)
    expect(children[0].killed).toBe(0)

    // The next poll has no racing events, so the empty snapshot wins.
    timers.advance(POLL)
    await flush()
    timers.advance(GRACE)
    expect(children[0].killed).toBe(1)
  })

  test("keeps polling while subscribed and stops when the last subscriber leaves", async () => {
    let calls = 0
    const { manager, timers } = setup({
      discover: async () => {
        calls += 1
        return []
      },
    })
    const unsubscribe = manager.subscribe()
    await flush()
    expect(calls).toBe(1)

    timers.advance(POLL)
    await flush()
    expect(calls).toBe(2)

    unsubscribe()
    timers.advance(POLL * 5)
    await flush()
    expect(calls).toBe(2)

    manager.subscribe()
    await flush()
    expect(calls).toBe(3)
  })

  test("keeps working from events when discovery fails", async () => {
    const { manager, children, errors } = setup({
      discover: async () => {
        throw new Error("service unavailable")
      },
    })
    manager.subscribe()
    await flush()
    manager.handleEvent(started("ses_a"))
    expect(children).toHaveLength(1)
    expect(errors).toHaveLength(0)
  })

  test("replaces a stopped inhibitor on a later poll while work is still active", async () => {
    const { manager, timers, children } = setup({ discover: async () => ["ses_a"] })
    manager.subscribe()
    await flush()
    expect(children).toHaveLength(1)

    children[0].emit("exit")
    timers.advance(POLL)
    await flush()
    expect(children).toHaveLength(2)
    expect(children[1].killed).toBe(0)

    manager.handleEvent(finished("session.execution.succeeded", "ses_a"))
    timers.advance(GRACE)
    expect(children[1].killed).toBe(1)
  })
})
