import { createContext, useContext } from 'react'

import type { Run } from '@/pages/control/glance'

/** The page's own run of Activate or Restart, one at a time for every page, and the way to start one; and Deactivate,
 * under way while `stopping`, with why it was last refused. */
export interface RobotRun {
  run: Run | null
  start: (kind: Run['kind']) => void
  stopping: boolean
  stopError: unknown
  stop: () => void
}

export const RobotRunContext = createContext<RobotRun | null>(null)

/** The run under way, or how the last that failed failed, and the way to start one. */
export function useRobotRun(): RobotRun {
  const value = useContext(RobotRunContext)
  if (value === null) throw new Error('useRobotRun outside RobotRunProvider')
  return value
}
