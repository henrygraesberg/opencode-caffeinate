import { describe, expect, test } from "bun:test"
import { createActivityTracker, toActivityEvent, type ActivityEvent, type CaffeinateEvent } from "../src/tracker.ts"

const sessionEvent = (
  type:
    | "session.execution.started"
    | "session.execution.succeeded"
    | "session.execution.failed"
    | "session.execution.interrupted"
    | "session.deleted",
  sessionID = "ses_a",
): CaffeinateEvent => ({ type, data: { sessionID } })

const jobEvent = (id: string, status: string): CaffeinateEvent => ({
  type: "experimental.job.updated",
  data: { info: { id, status } },
})

const started = (sessionID: string): ActivityEvent => ({ type: "session.started", sessionID })
const finished = (sessionID: string): ActivityEvent => ({ type: "session.finished", sessionID })

describe("toActivityEvent", () => {
  test("maps a session starting execution to session.started", () => {
    expect(toActivityEvent(sessionEvent("session.execution.started"))).toEqual({
      type: "session.started",
      sessionID: "ses_a",
    })
  })

  test.each(["session.execution.succeeded", "session.execution.failed", "session.execution.interrupted", "session.deleted"] as const)(
    "maps %s to session.finished",
    (type) => {
      expect(toActivityEvent(sessionEvent(type, "ses_b"))).toEqual({
        type: "session.finished",
        sessionID: "ses_b",
      })
    },
  )

  test("maps a running job update to job.updated running", () => {
    expect(toActivityEvent(jobEvent("sh_1", "running"))).toEqual({
      type: "job.updated",
      jobID: "sh_1",
      running: true,
    })
  })

  test.each(["completed", "error", "cancelled"])("maps a %s job update to job.updated not running", (status) => {
    expect(toActivityEvent(jobEvent("sh_1", status))).toEqual({
      type: "job.updated",
      jobID: "sh_1",
      running: false,
    })
  })

  test("ignores unrelated events", () => {
    expect(toActivityEvent({ type: "session.created", data: {} } as unknown as CaffeinateEvent)).toBeUndefined()
  })
})

describe("createActivityTracker", () => {
  test("is idle initially", () => {
    const tracker = createActivityTracker()
    expect(tracker.active).toBe(false)
    expect(tracker.sessionCount).toBe(0)
    expect(tracker.jobCount).toBe(0)
  })

  test("becomes active when a session starts and idle when it finishes", () => {
    const tracker = createActivityTracker()
    tracker.apply(started("ses_a"))
    expect(tracker.active).toBe(true)
    expect(tracker.sessionCount).toBe(1)

    tracker.apply(finished("ses_a"))
    expect(tracker.active).toBe(false)
    expect(tracker.sessionCount).toBe(0)
  })

  test("stays active until every session has finished", () => {
    const tracker = createActivityTracker()
    tracker.apply(started("ses_a"))
    tracker.apply(started("ses_b"))
    expect(tracker.sessionCount).toBe(2)

    tracker.apply(finished("ses_a"))
    expect(tracker.active).toBe(true)
    expect(tracker.sessionCount).toBe(1)

    tracker.apply(finished("ses_b"))
    expect(tracker.active).toBe(false)
  })

  test("treats duplicate starts and unknown finishes as idempotent", () => {
    const tracker = createActivityTracker()
    tracker.apply(started("ses_a"))
    tracker.apply(started("ses_a"))
    expect(tracker.sessionCount).toBe(1)

    tracker.apply(finished("ses_other"))
    expect(tracker.active).toBe(true)

    tracker.apply(finished("ses_a"))
    tracker.apply(finished("ses_a"))
    expect(tracker.active).toBe(false)
  })

  test("tracks running jobs independently of sessions", () => {
    const tracker = createActivityTracker()
    tracker.apply(started("ses_a"))
    tracker.apply({ type: "job.updated", jobID: "sh_1", running: true })
    tracker.apply(finished("ses_a"))
    expect(tracker.sessionCount).toBe(0)
    expect(tracker.jobCount).toBe(1)
    expect(tracker.active).toBe(true)

    tracker.apply({ type: "job.updated", jobID: "sh_1", running: false })
    expect(tracker.jobCount).toBe(0)
    expect(tracker.active).toBe(false)
  })

  test("keeps other jobs active when one job finishes", () => {
    const tracker = createActivityTracker()
    tracker.apply({ type: "job.updated", jobID: "sh_1", running: true })
    tracker.apply({ type: "job.updated", jobID: "sh_1", running: true })
    tracker.apply({ type: "job.updated", jobID: "se_1", running: true })
    expect(tracker.jobCount).toBe(2)

    tracker.apply({ type: "job.updated", jobID: "sh_1", running: false })
    expect(tracker.active).toBe(true)
    expect(tracker.jobCount).toBe(1)

    tracker.apply({ type: "job.updated", jobID: "se_1", running: false })
    expect(tracker.active).toBe(false)
  })

  test("clears both sessions and jobs", () => {
    const tracker = createActivityTracker()
    tracker.apply(started("ses_a"))
    tracker.apply({ type: "job.updated", jobID: "sh_1", running: true })

    tracker.clear()
    expect(tracker.active).toBe(false)
    expect(tracker.sessionCount).toBe(0)
    expect(tracker.jobCount).toBe(0)
  })

  test("merges and replaces sessions from discovery snapshots without touching jobs", () => {
    const tracker = createActivityTracker()
    tracker.apply({ type: "job.updated", jobID: "sh_1", running: true })
    tracker.apply(started("ses_a"))

    tracker.addSessions(["ses_b"])
    expect(tracker.sessionCount).toBe(2)
    expect(tracker.active).toBe(true)

    tracker.replaceSessions(["ses_c"])
    expect(tracker.sessionCount).toBe(1)
    expect(tracker.jobCount).toBe(1)

    tracker.replaceSessions([])
    expect(tracker.sessionCount).toBe(0)
    expect(tracker.active).toBe(true)
  })
})
