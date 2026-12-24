// Pure activity tracking: which sessions and background jobs are still doing work.
// Mirrors how OpenCode's own client derives "active" sessions:
// session.execution.started marks a session running, and succeeded/failed/interrupted
// marks it idle. Background jobs (background shells, subagents, media jobs) are
// tracked separately through experimental.job.updated.

export type CaffeinateEvent =
  | { type: "session.execution.started"; data: { sessionID: string } }
  | { type: "session.execution.succeeded"; data: { sessionID: string } }
  | { type: "session.execution.failed"; data: { sessionID: string } }
  | { type: "session.execution.interrupted"; data: { sessionID: string } }
  | { type: "session.deleted"; data: { sessionID: string } }
  | { type: "experimental.job.updated"; data: { info: { id: string; status: string } } }

export type ActivityEvent =
  | { type: "session.started"; sessionID: string }
  | { type: "session.finished"; sessionID: string }
  | { type: "job.updated"; jobID: string; running: boolean }

export function toActivityEvent(event: CaffeinateEvent): ActivityEvent | undefined {
  switch (event.type) {
    case "session.execution.started":
      return { type: "session.started", sessionID: event.data.sessionID }
    case "session.execution.succeeded":
    case "session.execution.failed":
    case "session.execution.interrupted":
    case "session.deleted":
      return { type: "session.finished", sessionID: event.data.sessionID }
    case "experimental.job.updated":
      return {
        type: "job.updated",
        jobID: event.data.info.id,
        running: event.data.info.status === "running",
      }
    default:
      return undefined
  }
}

export interface ActivityTracker {
  apply(event: ActivityEvent): void
  addSessions(sessionIDs: Iterable<string>): void
  replaceSessions(sessionIDs: Iterable<string>): void
  readonly active: boolean
  readonly sessionCount: number
  readonly jobCount: number
  clear(): void
}

export function createActivityTracker(): ActivityTracker {
  const sessions = new Set<string>()
  const jobs = new Set<string>()
  return {
    apply(event) {
      switch (event.type) {
        case "session.started":
          sessions.add(event.sessionID)
          break
        case "session.finished":
          sessions.delete(event.sessionID)
          break
        case "job.updated":
          if (event.running) jobs.add(event.jobID)
          else jobs.delete(event.jobID)
          break
      }
    },
    addSessions(sessionIDs) {
      for (const sessionID of sessionIDs) sessions.add(sessionID)
    },
    replaceSessions(sessionIDs) {
      sessions.clear()
      for (const sessionID of sessionIDs) sessions.add(sessionID)
    },
    get active() {
      return sessions.size > 0 || jobs.size > 0
    },
    get sessionCount() {
      return sessions.size
    },
    get jobCount() {
      return jobs.size
    },
    clear() {
      sessions.clear()
      jobs.clear()
    },
  }
}
