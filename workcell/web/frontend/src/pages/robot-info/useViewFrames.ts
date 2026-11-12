import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'

import { useHealth } from '@/health/context'

import { NO_FRAMES, type ViewFrames } from './frames'
import type { Scene } from './scene'

/**
 * Keeps `scene` drawing the coordinate frames the preferences say, as they change; what a scene built again is to draw
 * from the start is the returned ref's `current`.
 */
export function useViewFrames(scene: RefObject<Scene | null>): RefObject<ViewFrames> {
  const frames = useHealth().preferences?.view_frames ?? NO_FRAMES
  const latest = useRef(frames)
  useLayoutEffect(() => {
    latest.current = frames
  })
  useEffect(() => {
    scene.current?.showFrames(frames)
  }, [scene, frames])
  return latest
}
