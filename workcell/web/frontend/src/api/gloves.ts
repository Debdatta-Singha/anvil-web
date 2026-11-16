import { useCallback, useState } from 'react'

import { usePoll } from '@/lib/usePoll'

import { call, client, type Schemas } from './client'

export type GlovesStatus = Schemas['GlovesStatus']
export type GloveSide = Schemas['GloveSide']['side']
export type GloveMode = Schemas['GloveModeChange']['mode']

/** A hand's modes, in the order its glove's B steps through them, each with what the page calls it. */
export const GLOVE_MODES: readonly { mode: GloveMode; label: string }[] = [
  { mode: 'off', label: 'Off' },
  { mode: 'follow', label: 'Follow' },
  { mode: 'grasp', label: 'Grasp' },
]

/** The six channels of a RealHand's angles, in the order `angles` holds them. */
export const HAND_CHANNELS = ['Thumb', 'Thumb out', 'Index', 'Middle', 'Ring', 'Pinky'] as const

/** What each calibration pose asks of the wearer, by the pose's name. */
export const POSE_TEXT: Record<Schemas['GlovePose'], string> = {
  fist: 'Make fists',
  flat: 'Hands flat, fingers straight and together',
  spread: 'Spread the fingers wide',
}

/** The gloves as `GET /api/v1/gloves` reads them, every `periodMs` while the page is in sight, and `set` for the status
 *  an action answers with. */
export function useGloves(periodMs: number) {
  const [status, setStatus] = useState<GlovesStatus | null>(null)
  const [error, setError] = useState<unknown>(null)
  const reload = useCallback(() => {
    call(client.GET('/api/v1/gloves')).then(
      (next) => {
        setStatus(next)
        setError(null)
      },
      (refused: unknown) => setError(refused)
    )
  }, [])
  usePoll(reload, periodMs)
  return { status, error, set: setStatus }
}
