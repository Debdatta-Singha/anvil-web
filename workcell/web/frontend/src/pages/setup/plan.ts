import type { UrdfJoint } from '@/api/motors'
import type { WorkcellWire } from '@/api/workcell'

/** A zeroing run's plan as `GET /zeroing/plan` answers it, in degrees, each posture one angle per chain joint. */
export interface ZeroPlan {
  pin_deg: number
  parked_deg: number[]
  steps: (
    | { step: 'move'; deg: (number | null)[] }
    | { step: 'search'; joint: string; end: 'min' | 'max' }
    | { step: 'gripper'; end: 'min' | 'max' }
  )[]
}

/**
 * The poses `plan` takes every arm of `wire` through at once, each a `q` by actuator: where it is parked, then after
 * each `move`, a joint left `null` staying where it was, and each `search`, its joint at that end of its travel, where
 * the run meets its stop.
 */
export function planPoses(plan: ZeroPlan, wire: WorkcellWire, joints: UrdfJoint[]): number[][] {
  const q = new Array<number>(Math.max(...joints.map((joint) => joint.actuator ?? -1)) + 1).fill(0)
  const actuatorOf = (arm: string, joint: string) =>
    joints.find((candidate) => candidate.arm === arm && candidate.joint === joint)
  const chains = wire.robot.arms.map((arm) => ({
    arm: arm.name,
    joints: arm.description.joints,
  }))
  const pose = (deg: (number | null)[]) => {
    for (const { arm, joints: chain } of chains) {
      chain.forEach((joint, index) => {
        const value = deg[index]
        const actuator = actuatorOf(arm, joint.name)?.actuator
        if (value == null || actuator == null) return
        q[actuator] = (value * Math.PI) / 180
      })
    }
  }
  pose(plan.parked_deg)
  const poses = [[...q]]
  for (const step of plan.steps) {
    if (step.step === 'move') {
      pose(step.deg)
    } else if (step.step === 'search') {
      for (const { arm } of chains) {
        const found = actuatorOf(arm, step.joint)
        const travel = found?.travel_rad
        if (found?.actuator == null || !travel) continue
        q[found.actuator] = (step.end === 'min' ? travel[0] : travel[1]) ?? 0
      }
    } else {
      continue
    }
    poses.push([...q])
  }
  return poses
}
