import { Hand, Plus, RotateCcw, Target, Trash2 } from 'lucide-react'

import { insertRow, removeRow, restoreHoming, setRow, startFloat, stopFloat, useHoming } from '@/api/homing'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Card, CardLabel } from '@/components/ui/Card'
import { InfoTip } from '@/components/ui/InfoTip'
import { useHealth } from '@/health/context'
import { useAction } from '@/lib/useAction'

import { armLabel } from '../robot-info/data'

/**
 * The homing run: the park pose, where the arms sit while the robot is off, any waypoints, and the home pose, where
 * homing leaves them. Each is taught by hand: Float floats the arms, the operator moves them there, and Set saves
 * the row where they stand. The robot plays it from its next motion. Float starts only from a deactivated robot, which
 * it activates: nothing else is driving the arms when they go limp under the hand.
 */
export function Homing() {
  const { homing, error, setHoming } = useHoming()
  const { glance } = useHealth()
  const action = useAction()
  const phase = glance.robot?.phase
  const floating = glance.driver?.kind === 'float'
  const up = phase === 'up'
  const busy = action.pending !== null
  const taught = (name: string, change: () => Promise<Awaited<ReturnType<typeof setRow>>>) =>
    action.run(name, async () => setHoming(await change()))

  if (homing === undefined) {
    return error === null ? null : <ErrorNote error={error} />
  }
  if (homing.rows.length === 0) return null
  const last = homing.rows.length - 1

  return (
    <Card className="gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <CardLabel>Homing run</CardLabel>
          <p className="max-w-150 text-sm leading-5 text-muted">
            How the arms go from where they rest, the park pose, to where they start work, the home pose.
          </p>
          <InfoTip label="To set your own" className="self-start">
            Deactivate, start Float, move the arms by hand, and press Set here on each row. A unit hung or on a wall
            needs its own run, since the shipped one is for an arm standing upright.
          </InfoTip>
        </div>
        {floating ? (
          <Button variant="dark" size="sm" disabled={busy} onClick={() => action.run('stop', stopFloat)}>
            <Hand className="size-4" /> Stop floating
          </Button>
        ) : (
          <Button
            variant="quiet"
            size="sm"
            disabled={busy || phase !== 'down'}
            title={phase === 'down' ? undefined : 'Deactivate the robot first'}
            onClick={() => action.run('start', startFloat)}
          >
            <Hand className="size-4" /> Float
          </Button>
        )}
      </div>
      <p className="text-sm text-muted">
        {floating
          ? 'The arms float: move them where the row goes, then set it.'
          : up
            ? 'The arms hold where they are. Set a row here, or Deactivate, then Float to move them by hand.'
            : 'Start Float to move the arms by hand and set the rows.'}
      </p>
      <ol className="flex flex-col">
        {homing.rows.map((row, index) => (
          <li key={index} className="flex flex-wrap items-center gap-3 border-t border-line py-2">
            <span className="w-28 text-sm font-semibold">
              {index === 0 ? 'Park pose' : index === last ? 'Home pose' : `Waypoint ${index}`}
            </span>
            <span className="flex min-w-60 flex-1 flex-col font-mono text-[12px] text-muted">
              {row.arms.map((arm) => (
                <span key={arm.arm}>
                  {armLabel(glance.saved, arm.arm)}: {arm.q_deg.map((deg) => Math.round(deg)).join(', ')}°
                </span>
              ))}
            </span>
            <Button
              variant="quiet"
              size="sm"
              disabled={busy || !up}
              onClick={() => void taught(`set ${index}`, () => setRow(index))}
            >
              <Target className="size-4" /> Set here
            </Button>
            {index === 0 || index === last ? (
              // The park and home poses stay, and their Set lines up with the waypoints'.
              <span className="size-11" />
            ) : (
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Remove waypoint ${index}`}
                title={`Remove waypoint ${index}`}
                disabled={busy}
                onClick={() => void taught(`remove ${index}`, () => removeRow(index))}
              >
                <Trash2 className="size-4" />
              </Button>
            )}
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-2 border-t border-line pt-3">
        <Button
          variant="quiet"
          size="sm"
          disabled={busy || !up || last === 0}
          onClick={() => void taught('insert', () => insertRow(last))}
        >
          <Plus className="size-4" /> Add a waypoint here, before the home pose
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={busy || homing.shipped}
          onClick={() => void taught('restore', restoreHoming)}
        >
          <RotateCcw className="size-4" /> Use the shipped run
        </Button>
      </div>
      <ErrorNote error={action.error} />
    </Card>
  )
}
