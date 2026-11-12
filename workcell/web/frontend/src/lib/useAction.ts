import { useCallback, useState } from 'react'

import { stream } from '@/api/stream'

/**
 * A button's call to the backend: which action is under way, and why the last one was refused, so the page shows both.
 * One at a time: `run` while another runs is ignored, since the backend would refuse it as busy anyway.
 */
export function useAction() {
  const [pending, setPending] = useState<string | null>(null)
  const [error, setError] = useState<unknown>(null)

  const run = useCallback(
    async (name: string, action: () => Promise<unknown>): Promise<boolean> => {
      if (pending !== null) return false
      setPending(name)
      setError(null)
      try {
        await action()
        // Pending until the stream says how things stand after it, else the page shows them as they were before.
        await stream.flush()
        return true
      } catch (refused) {
        setError(refused)
        return false
      } finally {
        setPending(null)
      }
    },
    [pending]
  )

  const clearError = useCallback(() => setError(null), [])
  return { pending, error, run, clearError }
}
