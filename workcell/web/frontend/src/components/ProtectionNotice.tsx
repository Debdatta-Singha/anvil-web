import { ShieldAlert } from 'lucide-react'

import type { RobotStatus } from '@/api/client'
import { ACTIONS, stops } from '@/api/protection'
import { cn } from '@/lib/utils'

const DONE: Record<string, string> = {
  hold: 'The arms were frozen where they were, as by the e-stop.',
  park: 'The arms were taken from what drove them and went back to their park pose.',
  disable: 'The arms went back to their park pose and the robot was deactivated.',
}

/** A motor over a protection level, said on the page the operator is on with what was done about it. */
export function ProtectionNotice({ robot }: { robot: RobotStatus | undefined }) {
  const protection = robot?.protection
  const action = protection?.action
  if (protection === undefined || action === null || action === undefined) return null
  const stopped = stops(action)
  return (
    <div
      role="alert"
      className={cn(
        'flex shrink-0 items-start gap-3 rounded-lg border px-5 py-3.5',
        stopped ? 'border-bad-line bg-bad-bg text-bad-ink' : 'border-warn/30 bg-warn-bg text-warn'
      )}
    >
      <ShieldAlert className="mt-0.5 size-5 shrink-0" />
      <div className="flex flex-col gap-1 text-sm">
        <span className="font-semibold">
          Motor protection, {ACTIONS.find((offered) => offered.value === action)?.label.toLowerCase()}:{' '}
          {protection.why ?? 'a motor is over one of its levels'}.
        </span>
        <span>
          {stopped
            ? `${DONE[action]} Nothing new can drive the arms until the motor is back under the level; the levels are under Settings › Safety.`
            : 'Take the load off it or let it rest: past its limit a drive lets go of its joint.'}
        </span>
      </div>
    </div>
  )
}
