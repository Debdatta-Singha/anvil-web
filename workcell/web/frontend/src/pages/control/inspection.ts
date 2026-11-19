import { useCallback, useEffect, useState } from 'react'

import { call, client, type Schemas } from '@/api/client'
import { sizeText, storedLabel } from '@/api/teleop'
import type { WorkcellWire } from '@/api/workcell'

import { useLoaded } from '../robot-info/data'
import { clockText, whenText } from './time'

// How far playing moves each step, and the frame times asked for: the backend reads each from the file.
export const STEP_S = 0.1

/** The index of the last sample at or before `t_s`, the first before it starts. */
export function sampleAt(times: number[], t_s: number): number {
  let low = 0
  let high = times.length - 1
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    if ((times[middle] ?? 0) <= t_s) low = middle
    else high = middle - 1
  }
  return low
}

/**
 * What the episode is, in a line: its length, how often teleop took over, when, size and how it is stored; its session
 * heads it wherever it shows.
 */
export function episodeLine(episode: Schemas['Episode'], duration_s: number, interventions: number): string {
  const when = whenText(episode.recorded_at ?? episode.modified_at)
  const taken = interventions === 0 ? '' : ` · ${interventions} intervention${interventions === 1 ? '' : 's'}`
  return `${clockText(duration_s)}${taken} · ${when} · ${sizeText(episode.size_bytes)}, ${storedLabel(episode).toLowerCase()}`
}

/** Where an episode's Inspect page is. */
export function inspectPath(episode: { session: string; index: number }): string {
  return `/data/${encodeURIComponent(episode.session)}/${episode.index}`
}

/**
 * The episodes before and after `episode` in its session, by index, among those that can be inspected: the finished
 * ones of `episodes`. `undefined` at either end.
 */
export function neighborsOf(
  episodes: Schemas['Episode'][],
  episode: { session: string; index: number }
): { previous: Schemas['Episode'] | undefined; next: Schemas['Episode'] | undefined } {
  const inSession = episodes
    .filter((one) => one.session === episode.session && one.finished)
    .sort((a, b) => a.index - b.index)
  return {
    previous: inSession.findLast((one) => one.index < episode.index),
    next: inSession.find((one) => one.index > episode.index),
  }
}

/** The camera an episode is shown by first: the workcell's scene camera when it was recorded, else the first. */
export function leadCamera(saved: WorkcellWire | null | undefined, recorded: string[]): string | undefined {
  const roles = new Map(
    ((saved?.cameras ?? []) as { name: string; role?: string }[]).map((one) => [one.name, one.role])
  )
  return recorded.find((name) => roles.get(name) === 'scene') ?? recorded[0]
}

/** An episode read back for Inspect: its joints, thinned to what a plot draws, and the cameras it recorded. */
export function useInspection(path: { session: string; index: number }) {
  const load = useCallback(
    () => call(client.GET('/api/v1/episodes/{session}/{index}/inspect', { params: { path } })),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the episode is the key
    [path.session, path.index]
  )
  return useLoaded(load)
}

/** What `usePlayback` hands back: where the scrubber stands, and the calls that move it. */
export type Playback = ReturnType<typeof usePlayback>

/** Playing through `duration_s` a step at a time from where the scrubber stands, stopping at the end; a seek pauses. */
export function usePlayback(duration_s: number) {
  const [t_s, setT] = useState(0)
  const [playing, setPlaying] = useState(false)

  useEffect(() => {
    if (!playing) return
    const timer = setInterval(() => {
      setT((now) => {
        if (now + STEP_S < duration_s) return now + STEP_S
        setPlaying(false)
        return duration_s
      })
    }, STEP_S * 1000)
    return () => clearInterval(timer)
  }, [playing, duration_s])

  return {
    t_s,
    playing,
    scrub: setT,
    toggle: () => {
      if (!playing && t_s >= duration_s) setT(0)
      setPlaying(!playing)
    },
    seek: (time: number) => {
      setPlaying(false)
      setT(Math.min(Math.max(time, 0), duration_s))
    },
  }
}
