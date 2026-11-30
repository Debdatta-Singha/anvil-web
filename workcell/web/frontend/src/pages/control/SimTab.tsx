import { RotateCcw } from 'lucide-react'
import { useEffect, useState } from 'react'

import { call, client } from '@/api/client'
import { sceneCopy, sceneOrder, STAND } from '@/api/scenes'
import { updateWorkcell, type CameraConfig } from '@/api/workcell'
import { CameraView } from '@/components/CameraView'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Select } from '@/components/ui/Select'
import { useHealth } from '@/health/context'
import { useAction } from '@/lib/useAction'

import type { Glance } from './glance'
import { SimView } from './SimView'
import { TeleopAside } from './TeleopTab'

// The cameras beside the view are small, so a few frames a second shows what they see.
const CAMERA_RATE_HZ = 10
// How long the line saying the props were put back stays.
const PUT_BACK_MS = 2500
// How far the lift's column travels, meters: the SDK's `LIFT_STROKE_M`, past which it refuses a workcell.
const LIFT_STROKE_M = 0.3

/**
 * Control while the robot is in the sim: the world as MuJoCo shows it with the controls over it, and beside it the
 * session, the record button, the world's scene and how high the lift stands the robot, its episodes, and under them the robot's cameras,
 * each the column's width and scrolling on their own, to check a move went where it was meant to. In full screen, the world alone with its controls.
 */
export function SimTab({ glance, fullscreen }: { glance: Glance; fullscreen: boolean }) {
  if (fullscreen) return <SimView glance={glance} fullscreen />
  return (
    <div className="flex shrink-0 flex-col gap-2 md:min-h-0 md:flex-1 md:shrink md:flex-row">
      <div className="flex min-w-0 flex-col md:min-h-0 md:flex-1">
        <SimView glance={glance} />
      </div>
      <TeleopAside glance={glance} below={<SimCameras glance={glance} />}>
        <SimWorld glance={glance} />
      </TeleopAside>
    </div>
  )
}

/** The robot's cameras as the sim renders them, each the column's width, scrolling on their own. */
export function SimCameras({ glance }: { glance: Glance }) {
  const cameras = (glance.saved?.cameras ?? []) as CameraConfig[]
  if (cameras.length === 0) return null
  return (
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

/**
 * The world the sim stands the robot in: its scene, how far a robot on a stand has its lift raised, dragged and
 * saved on letting go, and a way to put the scene's props back, up or down. Either is changed only while the robot is down, and the sim shows the change at once; Activate
 * then drives it there. While it is up, a line says to Deactivate first.
 */
export function SimWorld({ glance }: { glance: Glance }) {
  const { preferences, reloadWorkcell } = useHealth()
  const save = useAction()
  const [scenes, setScenes] = useState<string[]>([])
  const [dragged, setDragged] = useState<number | null>(null)
  const [changed, setChanged] = useState(false)
  // When the props were last put back, for the line saying so, which fades on its own.
  const [putBack, setPutBack] = useState(false)
  useEffect(() => {
    call(client.GET('/api/v1/robot/sim/scenes')).then(setScenes, () => setScenes([]))
  }, [])
  useEffect(() => {
    if (!putBack) return
    const timer = setTimeout(() => setPutBack(false), PUT_BACK_MS)
    return () => clearTimeout(timer)
  }, [putBack])
  // Activating drives in what was changed, so the line saying to stops being true once the robot comes up.
  const upNow = glance.robot?.phase === 'up'
  const [wasUp, setWasUp] = useState(upNow)
  if (upNow !== wasUp) {
    setWasUp(upNow)
    if (upNow) setChanged(false)
  }
  const saved = glance.saved
  const robot = saved?.robot
  if (!saved || !robot) return null
  const phase = glance.robot?.phase
  const down = phase === 'down' || phase === 'failed'
  const busy = !down || save.pending !== null
  const scene = preferences?.sim_scene ?? null
  const savedCm = typeof robot.lift_raised_m === 'number' ? Math.round(robot.lift_raised_m * 100) : null
  const shownCm = dragged ?? savedCm
  const done = () => {
    setChanged(true)
    reloadWorkcell()
  }
  const commitLift = () => {
    if (dragged === null || dragged === savedCm) return setDragged(null)
    const liftRaisedM = dragged / 100
    void save
      .run('lift', async () => {
        await updateWorkcell((now) => ({ ...now, robot: { ...now.robot, lift_raised_m: liftRaisedM } }))
        done()
      })
      .finally(() => setDragged(null))
  }
  const chooseScene = (next: string | null) =>
    void save.run('scene', async () => {
      await call(client.PATCH('/api/v1/preferences', { body: { sim_scene: next } }))
      done()
    })

  return (
    <div className="flex shrink-0 flex-col gap-1.5 rounded-md bg-surface px-3 py-2.5">
      <div className="grid grid-cols-[3rem_1fr] items-center gap-x-2.5 gap-y-2">
        <span className="text-sm font-semibold text-muted">Scene</span>
        <Select
          label="Scene"
          size="sm"
          value={scene ?? STAND}
          disabled={busy}
          options={[null, ...sceneOrder(scenes)].map((name) => ({
            value: name ?? STAND,
            ...sceneCopy(name, Boolean(robot.stand)),
          }))}
          onChange={(next) => chooseScene(next === STAND ? null : next)}
        />
        {Boolean(robot.stand) && (
          <>
            <label htmlFor="sim-lift" className="text-sm font-semibold text-muted">
              Lift
            </label>
            <span className="flex min-w-0 items-center gap-2.5">
              <input
                id="sim-lift"
                type="range"
                aria-label="Lift height"
                min={0}
                max={Math.round(LIFT_STROKE_M * 100)}
                step={1}
                value={shownCm ?? Math.round((LIFT_STROKE_M * 100) / 2)}
                disabled={busy}
                onChange={(event) => setDragged(Number(event.target.value))}
                onPointerUp={commitLift}
                onKeyUp={commitLift}
                className="min-w-0 flex-1 cursor-pointer accent-accent disabled:cursor-not-allowed disabled:opacity-40"
              />
              <span className="w-12 shrink-0 text-right text-sm font-semibold tabular-nums">
                {shownCm === null ? '–' : `${shownCm} cm`}
              </span>
            </span>
          </>
        )}
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] text-muted">
          {putBack
            ? 'Props put back.'
            : !down
              ? `Deactivate to change the scene${robot.stand ? ' or the lift' : ''}; Activate again to drive in it.`
              : changed
                ? 'Changed in the sim now. Activate to drive in it.'
                : ''}
        </span>
        <Button
          variant="quiet"
          size="sm"
          className="shrink-0"
          title="Put everything on the bench back where the scene starts it; the robot stays where it is"
          disabled={save.pending !== null}
          onClick={() =>
            void save.run('reset', async () => {
              await call(client.POST('/api/v1/robot/sim/reset-props'))
              setPutBack(true)
            })
          }
        >
          <RotateCcw className="size-4" />
          Reset scene
        </Button>
      </div>
      <ErrorNote error={save.error} />
    </div>
  )
}
