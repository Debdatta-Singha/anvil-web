import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'

import { useHealth } from '@/health/context'

import { NO_FRAMES, type ViewFrames } from './frames'
import type { Scene } from './scene'

/**
 * Keeps `scene` drawing the coordinate frames the preferences say, as they change, `tools` each hand's tool frame link;
 * what a scene built again is to draw from the start is the returned ref's `current`.
 */
export function useViewFrames(
  scene: RefObject<Scene | null>,
  tools: string[]
): RefObject<{ frames: ViewFrames; tools: string[] }> {
  const frames = useHealth().preferences?.view_frames ?? NO_FRAMES
  const latest = useRef({ frames, tools })
  useLayoutEffect(() => {
    latest.current = { frames, tools }
  })
  useEffect(() => {
    scene.current?.showFrames(frames, tools)
  }, [scene, frames, tools])
  return latest
}
