import { useEffect, useState } from 'react'

import { call, client, type Schemas } from '@/api/client'

/** The value a menu of scenes gives the robot's stand alone, which the preferences name as no scene, `null`. */
export const STAND = 'stand'

// What each of the sim's scenes is called and holds, by its name; `null` is the robot's stand alone.
export const SCENES: Record<string, { label: string; description: string }> = {
  stand: { label: 'Just the stand', description: 'The robot on its stand, the ground around it' },
  workbench: { label: 'Workbench', description: 'Blocks to put in a tray, among a Devbox 2.0, fingers and cameras' },
  push_t: { label: 'Push-T', description: 'A T to slide onto its mark with the gripper closed' },
}

// No scene for a robot standing on no stand: the robot alone, on the ground.
const BARE = { label: 'Just the robot', description: 'The robot on the ground, nothing around it' }

/** A scene as its card says it, no scene by what `stand` says the robot stands on; one this page knows nothing of is
 *  named as the sim names it. */
export function sceneCopy(name: string | null, stand: boolean): { label: string; description?: string } {
  if (name === null && !stand) return BARE
  const known = SCENES[name ?? 'stand']
  if (known) return known
  const words = (name ?? '').replaceAll('_', ' ')
  return { label: words.charAt(0).toUpperCase() + words.slice(1) }
}

/** The scenes the sim offers a robot on `stand`, none on no stand; none until read, or where they cannot be. */
export function useSimScenes(stand: Schemas['Stand'] | null | undefined): string[] {
  const [scenes, setScenes] = useState<string[]>([])
  useEffect(() => {
    let current = true
    const query = stand ? { stand } : {}
    call(client.GET('/api/v1/robot/sim/scenes', { params: { query } })).then(
      (names) => current && setScenes(names),
      () => current && setScenes([])
    )
    return () => {
      current = false
    }
  }, [stand])
  return scenes
}
