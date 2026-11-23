/** The value a menu of scenes gives the robot's stand alone, which the preferences name as no scene, `null`. */
export const STAND = 'stand'

// What each of the sim's scenes is called and holds, by its name; `null` is the robot's stand alone.
export const SCENES: Record<string, { label: string; description: string }> = {
  stand: { label: 'Just the stand', description: 'The robot on its stand, the ground around it' },
  workbench: { label: 'Workbench', description: 'A Devbox 2.0, a gripper finger and two cameras to push and pick' },
  fruit_bowl: { label: 'Fruit bowl', description: 'Fruit in a bowl and a cutting board, to pick and place' },
}

/** The scenes with props first, then the rest in the order the sim lists them. */
export function sceneOrder(scenes: string[]): string[] {
  const first = ['workbench', 'fruit_bowl'].filter((name) => scenes.includes(name))
  return [...first, ...scenes.filter((name) => !first.includes(name))]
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
