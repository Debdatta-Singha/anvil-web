import { useEffect, useRef, useState } from 'react'

/**
 * `value`, changing at most once every `minMs`: a change that comes sooner waits its turn, and one replaced before then
 * is never shown, so a line that would flash past too quickly to read does not.
 */
export function useSteady<T>(value: T, minMs: number): T {
  const [shown, setShown] = useState(value)
  const shownAt = useRef(0)
  useEffect(() => {
    if (Object.is(value, shown)) return
    const wait = Math.max(0, shownAt.current + minMs - performance.now())
    const timer = setTimeout(() => {
      shownAt.current = performance.now()
      setShown(value)
    }, wait)
    return () => clearTimeout(timer)
  }, [value, shown, minMs])
  return shown
}
