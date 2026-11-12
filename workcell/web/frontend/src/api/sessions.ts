import { useCallback, useEffect, useMemo, useState } from 'react'

import { call, client, type Schemas } from './client'
import { useEvents, useOnReconnect, type StreamEvent } from './stream'

export interface Sessions {
  /** Every session, the most recently written first; `null` until the first read. */
  sessions: Schemas['SessionInfo'][] | null
  /** Every episode on disk, for the index each session records next. */
  episodes: Schemas['Episode'][]
  pinned: Schemas['SessionInfo'] | undefined
  error: unknown
  reload: () => void
}

/**
 * The sessions and their episodes, read again on every `recording` event: a start, a stop, a pin or a discard, from
 * this page, another one or the headset's buttons.
 */
export function useSessions(): Sessions {
  const [sessions, setSessions] = useState<Schemas['SessionInfo'][] | null>(null)
  const [episodes, setEpisodes] = useState<Schemas['Episode'][]>([])
  const [error, setError] = useState<unknown>(null)

  const reload = useCallback(() => {
    Promise.all([call(client.GET('/api/v1/sessions')), call(client.GET('/api/v1/episodes'))]).then(
      ([listed, onDisk]) => {
        setSessions(listed)
        setEpisodes(onDisk)
        setError(null)
      },
      (refused: unknown) => setError(refused)
    )
  }, [])
  useEffect(reload, [reload])
  useOnReconnect(reload)
  useEvents(
    useCallback(
      (event: StreamEvent) => {
        if (event.kind === 'recording' || event.kind === 'headset') reload()
      },
      [reload]
    )
  )

  return useMemo(
    () => ({ sessions, episodes, pinned: sessions?.find((session) => session.pinned), error, reload }),
    [sessions, episodes, error, reload]
  )
}
