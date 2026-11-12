import { useEffect, useSyncExternalStore } from 'react'

import { call, client } from './client'

/** A feature still in alpha, by the preference that shows it. */
export type AlphaFeature = 'operator_avatar' | 'collision_avoidance' | 'lerobot_export' | 'udcap_gloves'

/** Whether each feature still in alpha shows, each switched on its own. */
export type AlphaPreferences = Record<AlphaFeature, boolean>

// Read once for the whole page, since every episode row asks, and changed only from its setting. Every alpha feature
// is off until it has been read.
let alpha: AlphaPreferences = {
  operator_avatar: false,
  collision_avoidance: false,
  lerobot_export: false,
  udcap_gloves: false,
}
let read: Promise<void> | undefined
const listeners = new Set<() => void>()

function publish(next: AlphaPreferences): void {
  alpha = {
    operator_avatar: next.operator_avatar,
    collision_avoidance: next.collision_avoidance,
    lerobot_export: next.lerobot_export,
    udcap_gloves: next.udcap_gloves,
  }
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The alpha preferences as last read or saved. */
export function useAlphaPreferences(): AlphaPreferences {
  useEffect(() => {
    read ??= call(client.GET('/api/v1/preferences')).then(publish, () => {
      read = undefined
    })
  }, [])
  return useSyncExternalStore(subscribe, () => alpha)
}

/** Saves some of the alpha preferences and shows or hides what they cover at once. */
export async function setAlphaPreferences(next: Partial<AlphaPreferences>): Promise<void> {
  publish(await call(client.PATCH('/api/v1/preferences', { body: next })))
}
