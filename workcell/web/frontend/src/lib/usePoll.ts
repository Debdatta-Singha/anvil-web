import { useEffect } from 'react'

import { pageHidden } from '@/api/socket'

/**
 * Calls `poll` now and every `periodMs` while the page is in sight, and again the moment it comes back into sight:
 * never while it is hidden, when nobody sees what it reads. `null` polls nothing.
 */
export function usePoll(poll: () => void, periodMs: number | null): void {
  useEffect(() => {
    if (periodMs === null) return
    let timer: ReturnType<typeof setInterval> | null = null
    const watch = () => {
      if (timer !== null) clearInterval(timer)
      timer = null
      if (pageHidden()) return
      poll()
      timer = setInterval(poll, periodMs)
    }
    watch()
    document.addEventListener('visibilitychange', watch)
    return () => {
      if (timer !== null) clearInterval(timer)
      document.removeEventListener('visibilitychange', watch)
    }
  }, [poll, periodMs])
}
