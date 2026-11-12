import { useCallback, useEffect, useState } from 'react'

import { ApiError, call, client, type Schemas } from './client'
import { useEvents, type StreamEvent } from './stream'

/** The saved workcell's homing run, the park pose first and the home pose last, as `GET /workcell/homing` gives it. */
export type Homing = Schemas['Homing']

/** The homing run as read, read again whenever the settings change, from this page or another. */
export function useHoming() {
  const [homing, setHoming] = useState<Homing | undefined>(undefined)
  const [error, setError] = useState<unknown>(null)

  const reload = useCallback(() => {
    call(client.GET('/api/v1/workcell/homing')).then(
      (read) => {
        setHoming(read)
        setError(null)
      },
      (refused: unknown) => setError(refused)
    )
  }, [])
  useEffect(reload, [reload])
  useEvents(
    useCallback(
      (event: StreamEvent) => {
        if (event.kind === 'settings') reload()
      },
      [reload]
    )
  )
  return { homing, error, setHoming }
}

/** Row `index` set to where the arms stand now. */
export function setRow(index: number): Promise<Homing> {
  return call(client.PUT('/api/v1/workcell/homing/rows/{index}', { params: { path: { index } } }))
}

/** A waypoint where the arms stand now, put before row `index`. */
export function insertRow(index: number): Promise<Homing> {
  return call(client.POST('/api/v1/workcell/homing/rows/{index}', { params: { path: { index } } }))
}

/** The waypoint at row `index` taken out. */
export function removeRow(index: number): Promise<Homing> {
  return call(client.DELETE('/api/v1/workcell/homing/rows/{index}', { params: { path: { index } } }))
}

/** The run each arm ships with, put back. */
export function restoreHoming(): Promise<Homing> {
  return call(client.POST('/api/v1/workcell/homing/restore'))
}

/**
 * Every arm floating under the hand: the robot brought up if it is down, whatever driver is attached detached, and the
 * float driver attached in its place.
 */
export async function startFloat(down: boolean): Promise<void> {
  if (down) await call(client.POST('/api/v1/robot'))
  await call(client.DELETE('/api/v1/driver')).catch((error: unknown) => {
    if (!(error instanceof ApiError && error.code === 'no_driver')) throw error
  })
  await call(client.PUT('/api/v1/driver', { body: { name: 'float', options: {} } }))
}

/** The arms held where they stand, under their tunings again. */
export function stopFloat(): Promise<unknown> {
  return call(client.DELETE('/api/v1/driver'))
}
