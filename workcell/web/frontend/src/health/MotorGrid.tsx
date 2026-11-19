import { armsOf, type Health } from '@/api/motors'
import type { DriverStatus } from '@/api/teleop'
import { cn } from '@/lib/utils'
import { jointLabel, jointShort, loopSlow, type Glance } from '@/pages/control/glance'
import { armLabel } from '@/pages/robot-info/data'

const CHIP: Record<Health, string> = {
  ok: 'bg-[#e9f5ee] text-ok-ink',
  disabled: 'bg-surface text-muted',
  off: 'bg-surface text-muted',
  fault: 'bg-bad text-white animate-pulse',
  unreachable: 'bg-[#f6d3cf] text-[#8e3b34]',
}

/** What drives an arm, beside its row: the program while it has the arms, else what the driver says of it, the
 * Quest's clutch state, whether a follower follows, or whether it floats free. */
function armState(driver: DriverStatus | null, program: boolean, arm: string): string | null {
  if (program) return 'program'
  if (driver === null) return null
  if (driver.kind === 'episode_replay') return 'replay'
  if (driver.kind === 'float') return driver.status.floating ? 'floating' : null
  if (driver.kind === 'keyboard') return driver.status.driven === arm ? 'keys' : null
  if (driver.kind === 'leader_follower') {
    const follower = driver.status.followers.find((one) => one.name === arm)
    return follower === undefined ? null : follower.lag_rad === null ? 'not following' : 'following'
  }
  const quest = driver.status.arms.find((one) => one.name === arm)
  if (quest?.state === undefined || quest.state === null) return null
  return { idle: 'idle', anchoring: 'engaging', driving: 'driving', reclutch: 'release the clutch' }[quest.state]
}

/** Every motor, one row per arm: its temperature, red on a fault, tapped to its joint on Robot info. */
export function MotorGrid({ glance, onJoint }: { glance: Glance; onJoint: (actuator: number) => void }) {
  const { motors, health, state, robot, saved, driver, sim } = glance
  if (motors.length === 0) return null
  const slow = loopSlow(robot)
  const rate = state === undefined ? '—' : `${Math.round(state.achieved_hz)} Hz`
  return (
    <div className="flex shrink-0 flex-col gap-1.5 rounded-lg bg-card p-2">
      {armsOf(motors).map((arm) => {
        const said = armState(driver, robot?.policy?.driving === 'policy', arm)
        return (
          <div key={arm} className="flex items-center gap-1.5">
            <span className="flex w-24 shrink-0 flex-col px-1 leading-tight">
              <span className="truncate text-xs font-bold tracking-[0.06em]">
                {armLabel(saved, arm).replace(/ arm$/, '').toUpperCase()}
              </span>
              {said && (
                <span
                  className={cn('truncate text-[11px]', said === 'release the clutch' ? 'text-bad-ink' : 'text-muted')}
                >
                  {said}
                </span>
              )}
            </span>
            {motors
              .filter((motor) => motor.arm === arm)
              .map((motor) => {
                const motorHealth = health.get(motor.actuator) ?? 'off'
                const temp = state?.temp_mos_c[motor.actuator]
                return (
                  <button
                    key={motor.actuator}
                    type="button"
                    onClick={() => onJoint(motor.actuator)}
                    aria-label={`${armLabel(saved, arm)} ${jointLabel(motor.joint)}: ${motorHealth}`}
                    className={cn(
                      'flex h-10 min-w-0 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-[9px] text-[13px]',
                      CHIP[motorHealth]
                    )}
                  >
                    <span className="font-semibold">{jointShort(motor.joint)}</span>
                    <span className="font-mono">
                      {motorHealth === 'fault'
                        ? '!'
                        : motorHealth === 'unreachable' || temp === undefined || sim === true
                          ? '—'
                          : `${Math.round(temp)}°C`}
                    </span>
                  </button>
                )
              })}
            <span
              className={cn(
                'w-16 shrink-0 text-right font-mono text-[13px] font-semibold',
                state === undefined ? 'text-muted' : slow ? 'text-bad-ink' : 'text-ok-ink'
              )}
            >
              {rate}
            </span>
          </div>
        )
      })}
    </div>
  )
}
