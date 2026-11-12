import { useEffect, useRef, useState } from 'react'

import { call, client } from '@/api/client'
import { motorsOf, type Health, type UrdfJoint } from '@/api/motors'
import type { WorkcellWire } from '@/api/workcell'
import { ErrorNote } from '@/components/ErrorNote'
import { useArmLabels } from '@/pages/robot-info/data'
import { Scene } from '@/pages/robot-info/scene'
import { useViewFrames } from '@/pages/robot-info/useViewFrames'

/** The preset `name`'s robot standing at zero, the motors `silent` names by arm and joint drawn red. */
export default function SilentScene({
  name,
  wire,
  silent,
}: {
  name: string
  wire: WorkcellWire
  silent: { arm: string; joint: string }[]
}) {
  const container = useRef<HTMLDivElement>(null)
  const built = useRef<Scene | null>(null)
  const frames = useViewFrames(built)
  const [robot, setRobot] = useState<{ urdf: string; joints: UrdfJoint[] } | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [loading, setLoading] = useState(true)
  const labels = useArmLabels(wire, robot ? motorsOf(robot.joints) : [])
  const silentKey = JSON.stringify(silent)

  useEffect(() => {
    const path = { params: { path: { name } } }
    Promise.all([
      fetch(`/api/v1/workcell/presets/${name}/urdf`).then(async (reply) => {
        if (!reply.ok) throw new Error(`GET /workcell/presets/${name}/urdf answered ${reply.status}`)
        return reply.text()
      }),
      call(client.GET('/api/v1/workcell/presets/{name}/urdf/joints', path)),
    ]).then(([urdf, joints]) => setRobot({ urdf, joints }), setError)
  }, [name])

  useEffect(() => {
    if (container.current === null || robot === null) return
    const scene = new Scene(container.current)
    built.current = scene
    scene.showFrames(frames.current)
    const health = new Map<number, Health>()
    for (const motor of motorsOf(robot.joints)) {
      const red = (JSON.parse(silentKey) as typeof silent).some(
        (found) => found.arm === motor.arm && found.joint === motor.joint
      )
      if (red) health.set(motor.actuator, 'fault')
    }
    scene.load(robot.urdf, robot.joints, labels, () => {
      setLoading(false)
      scene.tint(health, null)
    })
    return () => {
      scene.dispose()
      built.current = null
    }
  }, [robot, labels, silentKey, frames])

  return (
    <div ref={container} className="relative h-72 overflow-hidden rounded-md border border-line">
      <ErrorNote error={error} className="m-4" />
      {loading && error === null && (
        <span className="absolute inset-x-0 bottom-3 text-center text-sm text-muted">Loading the robot's meshes…</span>
      )}
    </div>
  )
}
