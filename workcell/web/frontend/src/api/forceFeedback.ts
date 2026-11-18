import { useCallback, useEffect, useState } from 'react'

import { call, client, type RobotStatus, type Schemas } from './client'
import { useEvents, type StreamEvent } from './stream'

export type Feedback = Schemas['ForceFeedback']

/** The leaders' force feedback: as the robot runs it while one with leaders is up, else what the next one comes up with;
 * read again whenever any controller is retuned or the robot comes up or goes down. `undefined` until read, and the
 * refusal for a workcell without leaders. */
export function useForceFeedback(robot: RobotStatus | undefined) {
  const [feedback, setFeedback] = useState<Feedback | undefined>(undefined)
  const [refused, setRefused] = useState<unknown>(null)
  const [error, setError] = useState<unknown>(null)
  const reload = useCallback(() => {
    call(client.GET('/api/v1/force-feedback')).then(
      (read) => {
        setFeedback(read)
        setRefused(null)
      },
      (why: unknown) => setRefused(why)
    )
  }, [])
  useEffect(reload, [reload, robot?.up_since])
  useEvents(
    useCallback(
      (event: StreamEvent) => {
        if (event.kind === 'settings') reload()
      },
      [reload]
    )
  )
  const write = useCallback(async (patch: Partial<Feedback>) => {
    setError(null)
    try {
      setFeedback(await call(client.PATCH('/api/v1/force-feedback', { body: patch })))
    } catch (refused) {
      setError(refused)
    }
  }, [])
  return { feedback, refused, error, write }
}
