import { useCallback } from 'react'

import { call, client, type Schemas } from '@/api/client'

import { useLoaded } from '../robot-info/data'

/** `t_s` as Inspect's scrubber reads it, to the tenth: `1:02.4`. */
export function scrubText(t_s: number): string {
  const tenths = Math.max(0, Math.round(t_s * 10))
  const seconds = (tenths % 600) / 10
  return `${Math.floor(tenths / 600)}:${seconds.toFixed(1).padStart(4, '0')}`
}

/** Where `annotation` sits on Inspect's scrubber, seconds from the episode's first tick; `null` for one on the whole episode. */
export function annotationTime(annotation: Schemas['EpisodeAnnotation']): number | null {
  return annotation.t_s ?? null
}

/** The episode's annotations as its file says them. */
export function useAnnotations(path: { session: string; index: number }) {
  const load = useCallback(
    () => call(client.GET('/api/v1/episodes/{session}/{index}/annotations', { params: { path } })),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the episode is the key
    [path.session, path.index]
  )
  return useLoaded(load)
}
