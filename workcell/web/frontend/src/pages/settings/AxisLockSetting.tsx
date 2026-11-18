import { useMemo, useState } from 'react'

import { call, client } from '@/api/client'
import { useHoming } from '@/api/homing'
import { axisLockName, parseAxisLock } from '@/api/teleop'
import type { WorkcellWire } from '@/api/workcell'
import { Button } from '@/components/ui/Button'
import { Card, CardLabel } from '@/components/ui/Card'
import { InfoTip } from '@/components/ui/InfoTip'
import { useHealth } from '@/health/context'
import { cn } from '@/lib/utils'
import { armLabel, useLoaded } from '@/pages/robot-info/data'

import { AxisLockPicker, LockSummary } from './AxisLockPicker'

const loadTcpLinks = () => call(client.GET('/api/v1/workcell/urdf/tcp_links'))
// The lock an arm keeps before one is chosen: the gripper's approach, along its fingers, as the Quest app ships.
const SHIPPED_LOCK = 'gripper:z'

/**
 * Axis lock, as a setting of its own: the axes each arm keeps while locked, picked on the robot in 3D, and whether it
 * is locked now, switched here as a Quest button set to Axis lock switches it. `locks` is each arm's `axis_lock`, the
 * left arm's first; `held` its `axis_locks`, what it is locked to now, `null` unlocked.
 */
export function AxisLockSetting({
  saved,
  locks,
  held,
  busy,
  onPatch,
}: {
  saved: WorkcellWire
  locks: string[] | undefined
  held: (string | null)[]
  busy: boolean
  onPatch: (name: string, body: Record<string, unknown>) => void
}) {
  const { motors } = useHealth().glance
  const { homing } = useHoming()
  const tcpLinks = useLoaded(loadTcpLinks).value
  const followers = saved.robot.arms.flatMap((arm, index) => (arm.role === 'follower' ? [{ arm, index }] : []))
  const [picked, setPicked] = useState(0)
  const at = Math.min(picked, Math.max(followers.length - 1, 0))
  const follower = followers[at]
  const shown = [0, 1].map((index) => locks?.[index] ?? SHIPPED_LOCK)
  const lock = parseAxisLock(shown[at]!)
  const lockedNow = held[at] ?? null

  // The robot at its home pose, where the gripper stands ready to work, so its frame is turned as when it is locked.
  const q = useMemo(() => {
    const home = homing?.rows.at(-1)
    if (home === undefined) return null
    const pose: number[] = []
    for (const { arm, q_deg } of home.arms) {
      const chain = motors.filter((motor) => motor.arm === arm && motor.joint !== 'gripper')
      chain.forEach((motor, index) => {
        const deg = q_deg[index]
        if (deg !== undefined) pose[motor.actuator] = (deg * Math.PI) / 180
      })
    }
    return pose
  }, [homing, motors])

  return (
    <Card className="gap-3">
      <div className="flex flex-col gap-1">
        <CardLabel className="flex items-center gap-1.5">
          Axis lock
          <InfoTip>
            While an arm is locked, it moves only along the axes it keeps here, for a straight insert or a level slide.
            Lock it now from here, or set a Quest button to Axis lock to switch it from the headset.
          </InfoTip>
        </CardLabel>
        <p className="text-sm text-muted">Click an arrow or a ring to keep or drop that motion.</p>
      </div>
      {followers.length > 1 && (
        <div className="grid grid-cols-2 gap-1 rounded-md bg-surface p-1" role="tablist" aria-label="Arm">
          {followers.slice(0, 2).map(({ arm }, index) => (
            <button
              key={arm.name}
              type="button"
              role="tab"
              aria-selected={index === at}
              onClick={() => setPicked(index)}
              className={cn(
                'h-9 cursor-pointer rounded-[11px] text-sm',
                index === at ? 'bg-card font-semibold shadow-sm' : 'font-medium text-muted hover:text-ink'
              )}
            >
              {armLabel(saved, arm.name)}
              {held[index] !== null && held[index] !== undefined && ' · locked'}
            </button>
          ))}
        </div>
      )}
      <AxisLockPicker
        lock={lock}
        tcpLink={follower === undefined ? null : (tcpLinks?.[follower.index] ?? null)}
        q={q}
        disabled={busy}
        onChange={(next) =>
          onPatch('axis lock', { axis_lock: shown.map((name, index) => (index === at ? axisLockName(next) : name)) })
        }
      />
      <div className="flex min-h-11 items-center justify-between gap-3 border-t border-line pt-3 text-sm">
        <span>
          {lockedNow === null ? (
            <span className="text-muted">Not locked now</span>
          ) : (
            <>
              <span className="font-semibold">Locked now</span>{' '}
              <span className="text-muted">
                to <LockSummary lock={parseAxisLock(lockedNow)} />
              </span>
            </>
          )}
        </span>
        <Button
          size="sm"
          variant={lockedNow === null ? 'quiet' : 'dark'}
          disabled={busy}
          onClick={() =>
            onPatch(lockedNow === null ? 'lock' : 'release lock', {
              axis_locks: [0, 1].map((index) =>
                index === at ? (lockedNow === null ? shown[at] : null) : (held[index] ?? null)
              ),
            })
          }
        >
          {lockedNow === null ? 'Lock now' : 'Release'}
        </Button>
      </div>
    </Card>
  )
}
