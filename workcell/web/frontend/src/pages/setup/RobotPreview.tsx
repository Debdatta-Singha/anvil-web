import { useEffect, useRef, useState } from 'react'

import { call, client } from '@/api/client'
import type { UrdfJoint } from '@/api/motors'
import type { WorkcellWire } from '@/api/workcell'
import { ErrorNote } from '@/components/ErrorNote'
import { cn } from '@/lib/utils'
import { useViewFrames } from '@/pages/robot-info/useViewFrames'

import { planPoses } from './plan'
import { PreviewScene } from './previewScene'

/**
 * The preset `name`'s robot, `wire` its workcell, on a table whose edge runs behind its base. With `motion` it plays the
 * run that zeroes its arms' joint 1 again, as switching an OpenYAM's mount does, and shades the space that run sweeps;
 * `above`, it is seen from above with its bases in the accent, for how they sit against the table edge.
 */
export default function RobotPreview({
  name,
  wire,
  motion = false,
  above = false,
  className,
}: {
  name: string
  wire: WorkcellWire
  motion?: boolean
  above?: boolean
  className?: string
}) {
  const container = useRef<HTMLDivElement>(null)
  const built = useRef<PreviewScene | null>(null)
  const frames = useViewFrames(built)
  const [robot, setRobot] = useState<{ urdf: string; joints: UrdfJoint[]; plan: string | null } | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [loading, setLoading] = useState(true)
  const description = wire.robot.arms[0]?.description
  const variant = description ? `${description.family}/v${description.version}` : null

  useEffect(() => {
    const path = { params: { path: { name } } }
    const plan = { params: { query: { variant: variant ?? '', motors: ['J1'] } } }
    Promise.all([
      fetch(`/api/v1/workcell/presets/${name}/urdf`).then(async (reply) => {
        if (!reply.ok) throw new Error(`GET /workcell/presets/${name}/urdf answered ${reply.status}`)
        return reply.text()
      }),
      call(client.GET('/api/v1/workcell/presets/{name}/urdf/joints', path)),
      motion ? call(client.GET('/api/v1/zeroing/plan', plan)) : Promise.resolve(null),
    ]).then(([urdf, joints, planned]) => setRobot({ urdf, joints, plan: planned }), setError)
  }, [name, variant, motion])

  useEffect(() => {
    if (container.current === null || robot === null) return
    const scene = new PreviewScene(container.current)
    built.current = scene
    scene.showFrames(frames.current)
    const poses = robot.plan === null ? [] : planPoses(robot.plan, wire, robot.joints)
    const axes = wire.robot.arms.flatMap((arm) => {
      const j1 = (arm.description.joints as { name: string; motor: string }[]).find((joint) => joint.motor === 'J1')
      return robot.joints.find((joint) => joint.arm === arm.name && joint.joint === j1?.name)?.name ?? []
    })
    scene.load(robot.urdf, robot.joints, [], () => {
      setLoading(false)
      if (poses[0]) scene.pose(poses[0])
      scene.showTable()
      scene.play(poses, axes)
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
  }, [robot, wire, above, frames])

  return (
    <div ref={container} className={cn('relative h-64 overflow-hidden rounded-md border border-line', className)}>
      <ErrorNote error={error} className="m-4" />
      {loading && error === null && (
        <span className="absolute inset-x-0 bottom-3 text-center text-sm text-muted">Loading the robot…</span>
      )}
    </div>
  )
}
