import { useEffect, useSyncExternalStore } from 'react'

import { call, client } from './client'

/** An experimental feature, by the preference that shows it. */
export type ExperimentalFeature = 'operator_avatar' | 'collision_avoidance' | 'lerobot_export' | 'udcap_gloves'

/** Whether each experimental feature shows, each switched on its own. */
export type ExperimentalPreferences = Record<ExperimentalFeature, boolean>

// Read once for the whole page, since every episode row asks, and changed only from its setting. Every experimental one
// is off until it has been read.
let experimental: ExperimentalPreferences = {
  operator_avatar: false,
  collision_avoidance: false,
  lerobot_export: false,
  udcap_gloves: false,
}
let read: Promise<void> | undefined
const listeners = new Set<() => void>()

function publish(next: ExperimentalPreferences): void {
  experimental = {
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

/** The experimental features as last read or saved. */
export function useExperimental(): ExperimentalPreferences {
  useEffect(() => {
    read ??= call(client.GET('/api/v1/preferences')).then(publish, () => {
      read = undefined
    })
  }, [])
  return useSyncExternalStore(subscribe, () => experimental)
}

/** Saves some of the experimental features and shows or hides what they cover at once. */
export async function setExperimental(next: Partial<ExperimentalPreferences>): Promise<void> {
  publish(await call(client.PATCH('/api/v1/preferences', { body: next })))
}
