import { useState } from 'react'

import { call, client } from '@/api/client'
import type { CameraConfig } from '@/api/workcell'
import { CameraView } from '@/components/CameraView'
import { ErrorNote } from '@/components/ErrorNote'
import { useAction } from '@/lib/useAction'

import type { Glance } from './glance'
import { SimView } from './SimView'
import { TeleopAside } from './TeleopTab'

// The cameras beside the view are small, so a few frames a second shows what they see.
const CAMERA_RATE_HZ = 10
// How far the lift's column travels, meters: the SDK's `LIFT_STROKE_M`, past which it refuses a workcell.
const LIFT_STROKE_M = 0.3

/**
 * Control while the robot is in the sim: the world as MuJoCo shows it with the controls over it, and beside it the
 * session, the record button, how high the lift stands the robot, its episodes, and under them the robot's cameras,
 * each the column's width and scrolling on their own, to check a move went where it was meant to. In full screen, the world alone with its controls.
 */
export function SimTab({ glance, fullscreen }: { glance: Glance; fullscreen: boolean }) {
  if (fullscreen) return <SimView glance={glance} fullscreen />
  const cameras = (glance.saved?.cameras ?? []) as CameraConfig[]
  return (
    <div className="flex shrink-0 flex-col gap-2 md:min-h-0 md:flex-1 md:shrink md:flex-row">
      <div className="flex min-w-0 flex-col md:min-h-0 md:flex-1">
        <SimView glance={glance} />
      </div>
      <TeleopAside
        glance={glance}
        below={
          cameras.length > 0 && (
            // Its own scroll, so a robot with many cameras never scrolls the page under the world.
            <div className="flex min-h-40 flex-1 flex-col gap-1.5 overflow-y-auto" data-testid="sim-cameras">
              {cameras.map((camera) => (
                <CameraView
                  key={camera.name}
                  camera={camera.name}
                  rate={CAMERA_RATE_HZ}
                  className="aspect-video shrink-0 overflow-hidden rounded-md bg-ink"
                />
              ))}
            </div>
          )
        }
      >
        <LiftHeight glance={glance} />
      </TeleopAside>
    </div>
  )
}

/**
 * How far the saved robot's lift is raised, set by dragging and saved on letting go, which stands the world's robot that
 * high: at once while the robot is down, and only then, since its arms are not changed while it is up. A robot on no
 * stand has no lift, and no row.
 */
function LiftHeight({ glance }: { glance: Glance }) {
  const save = useAction()
  const [dragged, setDragged] = useState<number | null>(null)
  const robot = glance.saved?.robot
  if (!glance.saved || !robot?.stand) return null
  const savedCm = typeof robot.lift_raised_m === 'number' ? Math.round(robot.lift_raised_m * 100) : null
  const shownCm = dragged ?? savedCm
  const phase = glance.robot?.phase
  const down = phase === 'down' || phase === 'failed'
  const saved = glance.saved
  const commit = () => {
    if (dragged === null || dragged === savedCm) return setDragged(null)
    const wire = { ...saved, robot: { ...robot, lift_raised_m: dragged / 100 } }
    void save.run('lift', () => call(client.PUT('/api/v1/workcell', { body: wire }))).finally(() => setDragged(null))
  }
  return (
    <div className="flex shrink-0 flex-col gap-1">
      <div
        className="flex items-center gap-2.5 rounded-md bg-surface px-3 py-2"
        title={down ? undefined : 'Deactivate the robot to change it; Activate stands it at the new height'}
      >
        <label htmlFor="sim-lift" className="text-sm font-semibold text-muted">
          Lift
        </label>
        <input
          id="sim-lift"
          type="range"
          aria-label="Lift height"
          min={0}
          max={Math.round(LIFT_STROKE_M * 100)}
          step={1}
          value={shownCm ?? Math.round((LIFT_STROKE_M * 100) / 2)}
          disabled={!down || save.pending !== null}
          onChange={(event) => setDragged(Number(event.target.value))}
          onPointerUp={commit}
          onKeyUp={commit}
          className="min-w-0 flex-1 cursor-pointer accent-accent disabled:cursor-not-allowed disabled:opacity-40"
        />
        <span className="w-12 shrink-0 text-right text-sm font-semibold tabular-nums">
          {shownCm === null ? '–' : `${shownCm} cm`}
        </span>
      </div>
      <ErrorNote error={save.error} />
    </div>
  )
}
