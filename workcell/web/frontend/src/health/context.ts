import { createContext, useContext } from 'react'

import type { Schemas } from '@/api/client'
import type { UrdfJoint } from '@/api/motors'
import type { Glance } from '@/pages/control/glance'

import type { Category, DetailsId } from './categories'

interface Health {
  glance: Glance
  categories: Category[]
  /** Frames the arms' CAN links dropped since the robot came up; `null` without kernel counters. */
  canDrops: number | null
  /** The cameras dropping frames now, by name. */
  camerasDropping: string[]
  /** The saved workcell's URDF joints and the motors they follow; `undefined` while they load. */
  joints: UrdfJoint[] | undefined
  /** The saved workcell's URDF, read again with its joints so a drawing never outlives the workcell it drew. */
  urdf: { value: string | undefined; error: unknown }
  /** The backend's preferences; `undefined` while they load. */
  preferences: Schemas['Preferences'] | undefined
  /** Reads the saved workcell, its joints and its URDF again, after something changed them. */
  reloadWorkcell: () => void
  /** The details open over the page, `null` with none. */
  opened: DetailsId | null
  open: (details: DetailsId | null) => void
}

export const HealthContext = createContext<Health | null>(null)

/** What every page knows of the robot's health, read once for the whole page. */
export function useHealth(): Health {
  const health = useContext(HealthContext)
  if (health === null) throw new Error('useHealth needs a HealthProvider above it')
  return health
}
