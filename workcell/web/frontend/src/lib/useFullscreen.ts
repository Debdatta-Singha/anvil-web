import { useEffect, useState } from 'react'

// In full screen, what floats over the page fades this long after the pointer last moved.
const IDLE_MS = 2500

/**
 * The page over the whole screen while `on`: the browser's full screen where it has one, the page alone where it has
 * none; `onLeave` when Esc, or the browser, ends it. The whole document goes, not one element of it, so a
 * dialog, which opens outside whatever asked for it, still shows. Returns whether the pointer has rested for `IDLE_MS`
 * while `on`, when the controls over the page get out of the way.
 */
export function useFullscreen(on: boolean, onLeave: () => void): boolean {
  const [idle, setIdle] = useState(false)
  useEffect(() => {
    if (!on) return
    const page = document.documentElement
    void page.requestFullscreen?.()?.catch(() => undefined)
    let timer = setTimeout(() => setIdle(true), IDLE_MS)
    const onMove = () => {
      setIdle(false)
      clearTimeout(timer)
      timer = setTimeout(() => setIdle(true), IDLE_MS)
    }
    const onChange = () => {
      if (document.fullscreenElement === null) onLeave()
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && document.querySelector('[role="dialog"]') === null) onLeave()
    }
    document.addEventListener('pointermove', onMove)
    document.addEventListener('pointerdown', onMove)
    // Focus reaching a faded control by Tab shows the controls, so nothing is pressed unseen.
    document.addEventListener('focusin', onMove)
    document.addEventListener('fullscreenchange', onChange)
    document.addEventListener('keydown', onKey)
    return () => {
      clearTimeout(timer)
      setIdle(false)
      document.removeEventListener('pointermove', onMove)
      document.removeEventListener('pointerdown', onMove)
      document.removeEventListener('focusin', onMove)
      document.removeEventListener('fullscreenchange', onChange)
      document.removeEventListener('keydown', onKey)
      if (document.fullscreenElement === page) void document.exitFullscreen()
    }
  }, [on, onLeave])
  return idle
}
