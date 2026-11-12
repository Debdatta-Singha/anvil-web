import { call, client } from './client'

// Amplitude's own rule for a session: a run of events, ended by this long without one.
const SESSION_TIMEOUT_MS = 30 * 60_000
// Where the session is kept, so a reload or another tab of this browser carries on the same one.
const SESSION_KEY = 'anvil.analytics-session'

interface Session {
  // Its start, milliseconds since the Unix epoch, as Amplitude numbers a session.
  id: number
  lastMs: number
}

// The session where the browser keeps nothing, a private window say.
let unkept: Session | null = null

/**
 * Something only the page knows, as Amplitude names events: `track('Setup Guide Step Viewed', { step })`. The backend
 * sends it on with its own events, so it waits on the box while there is no internet. What the page asks the backend
 * for is the backend's to report, not the page's.
 */
export function track(event: string, properties?: Record<string, unknown>): void {
  const body = { event, properties: properties ?? {}, session_id: session(Date.now()) }
  // A backend that does not answer is no reason to tell the operator anything: the page just goes unreported.
  call(client.POST('/api/v1/telemetry/events', { body })).catch(() => undefined)
}

/** The session an event at `nowMs` falls in: the last one, or a new one after the timeout. */
function session(nowMs: number): number {
  const last = kept() ?? unkept
  const current = { id: last !== null && nowMs - last.lastMs < SESSION_TIMEOUT_MS ? last.id : nowMs, lastMs: nowMs }
  unkept = current
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(current))
  } catch {
    // Kept in memory instead, for as long as the page stays open.
  }
  return current.id
}

function kept(): Session | null {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null')
    if (typeof stored !== 'object' || stored === null) return null
    const { id, lastMs } = stored as Partial<Session>
    return typeof id === 'number' && typeof lastMs === 'number' ? { id, lastMs } : null
  } catch {
    return null
  }
}
