import type { UrdfJoint } from '@/api/motors'
import type { WorkcellWire } from '@/api/workcell'

/**
 * The poses a zeroing run's `plan`, as `GET /zeroing/plan` writes it, takes every arm of `wire` through at once, each a
 * `q` by actuator: where it is parked, then after each `move`, a joint written `hold` staying where it was, and each
 * `search`, its joint at that end of its travel, where the run meets its stop.
 */
export function planPoses(plan: string, wire: WorkcellWire, joints: UrdfJoint[]): number[][] {
  const q = new Array<number>(Math.max(...joints.map((joint) => joint.actuator ?? -1)) + 1).fill(0)
  const actuatorOf = (arm: string, joint: string) =>
    joints.find((candidate) => candidate.arm === arm && candidate.joint === joint)
  const chains = wire.robot.arms.map((arm) => ({
    arm: arm.name,
    joints: arm.description.joints as { name: string; motor: string }[],
  }))
  const poses: number[][] = []
  for (const line of plan.trim().split('\n')) {
    const [kind = '', ...words] = line.trim().split(/\s+/)
    if (kind === 'parked' || kind === 'move') {
      for (const { arm, joints: chain } of chains) {
        chain.forEach((joint, index) => {
          const word = words[index]
          const actuator = actuatorOf(arm, joint.name)?.actuator
          if (word === undefined || word === 'hold' || actuator == null) return
          q[actuator] = (Number(word) * Math.PI) / 180
        })
      }
    } else if (kind === 'search') {
      const [motor, end] = words
      for (const { arm, joints: chain } of chains) {
        const found = actuatorOf(arm, chain.find((joint) => joint.motor === motor)?.name ?? '')
        const travel = found?.travel_rad
        if (found?.actuator == null || !travel) continue
        q[found.actuator] = (end === 'min' ? travel[0] : travel[1]) ?? 0
      }
    } else {
      continue
    }
    poses.push([...q])
  }
  return poses
}
