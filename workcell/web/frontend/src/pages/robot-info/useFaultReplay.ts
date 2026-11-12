import { useCallback, useEffect, useState } from 'react'

import { call, client, type Schemas } from '@/api/client'
import type { StateData } from '@/api/stream'

// How often a frame of the replay is drawn: the rate the backend samples the loop at.
const FRAME_MS = 1000 / 30
// How long the frame the fault was seen in stays up once the replay reaches it.
const HOLD_MS = 1500

export type FaultClip = Schemas['FaultReplay']

/** One frame of a replay being played: the loop as it read, and how long before the fault that was, seconds. */
export interface ReplayFrame {
  state: StateData
  beforeS: number
}

/** How much of the loop `clip` holds, seconds. */
export function clipLengthS(clip: FaultClip): number {
  const [first, last] = [clip.frames[0], clip.frames.at(-1)]
  return first === undefined || last === undefined ? 0 : (last.t_ns - first.t_ns) / 1e9
}

const loadClip = () => call(client.GET('/api/v1/robot/fault-replay'))

/**
 * The backend's clip of the robot's latest fault, read again each time `faultKey` changes, and the frame of it being
 * played back in real time after `play`, until it ends or `stop`.
 */
export function useFaultReplay(faultKey: string): {
  clip: FaultClip | null
  frame: ReplayFrame | null
  play: () => void
  stop: () => void
} {
  const [clip, setClip] = useState<FaultClip | null>(null)
  const [startedMs, setStartedMs] = useState<number | null>(null)
  const [index, setIndex] = useState(0)
  useEffect(() => {
    let current = true
    loadClip().then(
      (read) => current && setClip(read),
      () => undefined
    )
    return () => {
      current = false
    }
  }, [faultKey])

  useEffect(() => {
    const frames = clip?.frames ?? []
    const first = frames[0]
    if (startedMs === null || first === undefined) return
    const timer = setInterval(() => {
      const elapsedNs = (performance.now() - startedMs) * 1e6
      const lengthNs = (frames.at(-1)?.t_ns ?? first.t_ns) - first.t_ns
      if (elapsedNs > lengthNs + HOLD_MS * 1e6) setStartedMs(null)
      else setIndex(frames.findLastIndex((frame) => frame.t_ns - first.t_ns <= elapsedNs))
    }, FRAME_MS)
    return () => clearInterval(timer)
  }, [clip, startedMs])

  const play = useCallback(() => {
    // Read again first: the fault may be newer than the page's last look.
    loadClip().then(
      (read) => {
        setClip(read)
        setIndex(0)
        setStartedMs(performance.now())
      },
      () => undefined
    )
  }, [])
  const stop = useCallback(() => setStartedMs(null), [])

  const shown = startedMs === null ? undefined : clip?.frames[index]
  const last = clip?.frames.at(-1)
  const frame =
    shown === undefined || last === undefined
      ? null
      : { state: shown.state as unknown as StateData, beforeS: (last.t_ns - shown.t_ns) / 1e9 }
  return { clip, frame, play, stop }
}
