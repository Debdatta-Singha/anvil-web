import { useCallback, useState } from 'react'

import { call, client, type Schemas } from '@/api/client'
import { usePoll } from '@/lib/usePoll'

// How often the run is read while one is under way, and while none is.
const RUNNING_PERIOD_MS = 250
const IDLE_PERIOD_MS = 2000

/** The zeroing run's status, read again at the pace a run needs, and by `reload`, which resolves once it is read. */
export function useZeroing(): {
  status: Schemas['ZeroingStatus'] | undefined
  error: unknown
  reload: () => Promise<void>
} {
  const [status, setStatus] = useState<Schemas['ZeroingStatus'] | undefined>(undefined)
  const [error, setError] = useState<unknown>(null)
  const reload = useCallback(
    () =>
      call(client.GET('/api/v1/zeroing')).then(
        (read) => {
          setStatus(read)
          setError(null)
        },
        (refused: unknown) => setError(refused)
      ),
    []
  )
  const running = status?.run != null
  usePoll(reload, running ? RUNNING_PERIOD_MS : IDLE_PERIOD_MS)
  return { status, error, reload }
}
