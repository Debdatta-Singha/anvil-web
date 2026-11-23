import { useEffect, useRef, useState } from 'react'

import { call, client } from '@/api/client'
import type { UrdfJoint } from '@/api/motors'
import { presetRobot, type WorkcellWire } from '@/api/workcell'
import { ErrorNote } from '@/components/ErrorNote'
import { Loading } from '@/components/Loading'
import { cn } from '@/lib/utils'

import { planPoses, type ZeroPlan } from './plan'
import { PreviewScene } from './previewScene'

/**
 * The preset `name`'s robot, `wire` its workcell, on a table whose edge runs behind its base. With `motion` it plays the
 * run that zeroes its arms' joint 1 again, as switching an OpenYAM's mount does, and shades the space that run sweeps;
 * `above`, it is seen from above with its bases in the accent, for how they sit against the table edge; `wrist`, its
 * first arm's wrist is seen close up, its last three joints, for a family whose versions differ there.
 */
export default function RobotPreview({
  name,
  wire,
  motion = false,
  above = false,
  wrist = false,
  className,
}: {
  name: string
  wire: WorkcellWire
  motion?: boolean
  above?: boolean
  wrist?: boolean
  className?: string
}) {
  const container = useRef<HTMLDivElement>(null)
  const built = useRef<PreviewScene | null>(null)
  const [robot, setRobot] = useState<{ urdf: string; joints: UrdfJoint[]; plan: ZeroPlan | null } | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [loading, setLoading] = useState(true)
  const description = wire.robot.arms[0]?.description
  const variant = description ? `${description.family}/v${description.version}` : null

  useEffect(() => {
    const plan = { params: { query: { variant: variant ?? '', joints: ['joint_1'] } } }
    Promise.all([
      presetRobot(name),
      motion ? call(client.GET('/api/v1/zeroing/plan', plan)) : Promise.resolve(null),
    ]).then(([drawn, planned]) => setRobot({ ...drawn, plan: planned as ZeroPlan | null }), setError)
  }, [name, variant, motion])

  useEffect(() => {
    if (container.current === null || robot === null) return
    setLoading(true)
    const scene = new PreviewScene(container.current)
    built.current = scene
    const poses = robot.plan === null ? [] : planPoses(robot.plan, wire, robot.joints)
    const axes = wire.robot.arms.flatMap((arm) => {
      const j1 = arm.description.joints.find((joint) => joint.motor === 'J1')
      return robot.joints.find((joint) => joint.arm === arm.name && joint.joint === j1?.name)?.name ?? []
    })
    const firstArm = wire.robot.arms[0]
    const wristJoints = ((firstArm?.description.joints ?? []) as { name: string }[]).slice(-3).flatMap((joint) => {
      return robot.joints.find((drawn) => drawn.arm === firstArm?.name && drawn.joint === joint.name)?.name ?? []
    })
    scene.load(robot.urdf, robot.joints, [], () => {
      setLoading(false)
      if (poses[0]) scene.pose(poses[0])
      scene.showTable(axes)
      scene.play(poses, axes)
      if (wrist) scene.viewWrist(wristJoints)
      if (!above) return
      scene.markBase(axes)
      scene.viewFromAbove()
    })
    // Framed as its meshes arrive: standing in the run's first move, its tallest, the whole run stays in view.
    if (poses[1]) scene.pose(poses[1])
    return () => {
      scene.dispose()
      built.current = null
    }
  }, [robot, wire, above, wrist])

  return (
    <div
      ref={container}
      className={cn(
        'relative h-64 overflow-hidden rounded-md border border-line [&_canvas]:transition-opacity [&_canvas]:duration-200',
        loading && '[&_canvas]:opacity-0',
        className
      )}
    >
      <ErrorNote error={error} className="m-4" />
      {loading && error === null && (
        <Loading
          label="Loading the robot…"
          family={description?.family}
          className="pointer-events-none absolute inset-0"
        />
      )}
    </div>
  )
}
