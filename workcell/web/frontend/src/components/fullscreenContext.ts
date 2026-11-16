import { createContext } from 'react'

/** Whether the page fills the screen, and the way in and out, for a view to offer from inside itself. */
export interface Fullscreen {
  on: boolean
  toggle: () => void
}

export const FullscreenContext = createContext<Fullscreen | null>(null)
