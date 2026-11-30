import { useSyncExternalStore } from 'react'

import type { RobotStatus } from './client'
import { stream, useConnected, useTopic, type StreamEvent } from './stream'

// The robot topic's rate on every page: the header's phase and fault, and what a page's buttons are enabled by.
const ROBOT_RATE_HZ = 5
// Events kept for Robot info's errors, newest first.
const EVENT_LOG_LENGTH = 200

/** The robot as the stream last said, `undefined` before the first message or while the backend is unreachable. */
export function useRobot(): RobotStatus | undefined {
  const connected = useConnected()
  const latest = useTopic('robot', ROBOT_RATE_HZ)
  return connected ? latest?.data : undefined
}

/** Why this host cannot drive the hardware, open a UVC camera or drive a RealHand, in the backend's words: `null` where
 * it can, and before the stream first says. Off Linux all three are set, and the controls that need one say so. */
export function useHostLimits(): { hardware: string | null; cameras: string | null; hands: string | null } {
  const robot = useRobot()
  return {
    hardware: robot?.hardware_unsupported ?? null,
    cameras: robot?.cameras_unsupported ?? null,
    hands: robot?.hands_unsupported ?? null,
  }
}

export { PHASE_LABELS } from './phases'

/** The robot's fault, the backend's own words with how to recover, `null` while it has none. */
export function faultOf(robot: RobotStatus | undefined): string | null {
  if (robot?.phase !== 'failed') return null
  return robot.error ?? 'the robot failed; Deactivate, then Activate again to recover'
}

/** An event as the page received it. */
export interface LoggedEvent extends StreamEvent {
  received: Date
}

let eventLog: LoggedEvent[] = []
const eventLogListeners = new Set<() => void>()

// Logged from the page's first load, whichever page that is, so Robot info shows what happened before it was opened.
stream.onEvent((event) => {
  eventLog = [{ ...event, received: new Date() }, ...eventLog].slice(0, EVENT_LOG_LENGTH)
  for (const listener of eventLogListeners) listener()
})

function subscribeEventLog(listener: () => void): () => void {
  eventLogListeners.add(listener)
  return () => eventLogListeners.delete(listener)
}

/** Every event since the page loaded, newest first. */
export function useEventLog(): LoggedEvent[] {
  return useSyncExternalStore(subscribeEventLog, () => eventLog)
}
