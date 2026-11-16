// From anvil-robotics/animations, as are all of assets/animations, each drawn from the robot's CAD.
import juggleUrl from '@/assets/animations/openarm-juggle.json?url'
import dribbleUrl from '@/assets/animations/openyam-dribble-3d.json?url'
import { useHealth } from '@/health/context'
import { cn } from '@/lib/utils'

import { Animation } from './Animation'

/**
 * The robot at play, with `label` beneath it: what a view shows while what it draws loads. The arms of `family`, the
 * saved workcell's unless said: an OpenYAM dribbling a ball, else the OpenArm juggling three.
 */
export function Loading({ label, family, className }: { label: string; family?: string; className?: string }) {
  const { glance } = useHealth()
  const drawn = family ?? glance.mode?.family
  return (
    <div role="status" className={cn('flex flex-col items-center justify-center gap-1', className)}>
      <Animation src={drawn === 'openyam' ? dribbleUrl : juggleUrl} className="h-32 w-40" />
      <span className="text-sm text-muted">{label}</span>
    </div>
  )
}
