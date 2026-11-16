import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import type { UrdfJoint } from '@/api/motors'
import { Loading } from '@/components/Loading'
import { Scene, type ArmLabel } from '@/pages/robot-info/scene'
import { useViewFrames } from '@/pages/robot-info/useViewFrames'

/** The robot drawn from its URDF, posed by `q`, a sample of a recorded episode; drawn again only when a joint moves. */
export default function ReplayScene({
  urdf,
  joints,
  labels,
  q,
}: {
  urdf: string
  joints: UrdfJoint[]
  labels: ArmLabel[]
  q: number[] | undefined
}) {
  const container = useRef<HTMLDivElement>(null)
  const scene = useRef<Scene | null>(null)
  const [loading, setLoading] = useState(true)
  const frames = useViewFrames(scene)
  const latest = useRef(q)
  useLayoutEffect(() => {
    latest.current = q
  })

  useEffect(() => {
    if (container.current === null) return
    const built = new Scene(container.current)
    scene.current = built
    built.showFrames(frames.current)
    built.load(urdf, joints, labels, () => setLoading(false))
    if (latest.current) built.pose(latest.current)
    return () => {
      built.dispose()
      scene.current = null
    }
  }, [urdf, joints, labels, frames])

  useEffect(() => {
    if (q) scene.current?.pose(q)
  }, [q])

  return (
    <div ref={container} className="relative size-full overflow-hidden">
      {loading && <Loading label="Loading the robot's meshes…" className="pointer-events-none absolute inset-0" />}
    </div>
  )
}
