import { describe, expect, it } from 'vitest'

import { armPresetLine, changedCount, gripperPresetLine, savedControllers, savedTuning, withField } from './tuning'
import type { WorkcellWire } from './workcell'

const assist = { max_torque_nm: 1.5, stiffness_nm_per_m: 50, opening_scale: 1, shut_torque_nm: 0 }

const wire = {
  robot: {
    arms: [
      {
        name: 'left',
        bus: 'follower_l',
        role: 'follower',
        side: 'left',
        description: {
          family: 'openarm',
          version: 2,
          joints: [
            { name: 'joint_1', gravity: { scale: 0.9, offset_nm: 0.1 } },
            { name: 'joint_2', gravity: { scale: 1, offset_nm: 0 } },
          ],
          gripper: { kp: 0.1, kd: 0.05, grip_assist: assist },
          tuning: {
            joint: {
              joints: [
                { kp: 40, kd: 3 },
                { kp: 30, kd: 2 },
              ],
            },
            ee_pose: {
              joints: [
                { kp: 20, kd: 1 },
                { kp: 10, kd: 1 },
              ],
            },
            leader_follower: { joints: [] },
          },
        },
      },
    ],
  },
  cameras: [],
} as unknown as WorkcellWire

describe('controller tuning', () => {
  it("reads a saved controller's gains from its own section and the gravity and gripper from the arm", () => {
    const [arm] = savedTuning(wire, 'ee_pose')
    expect(arm?.joints.map((gains) => gains.kp)).toEqual([20, 10])
    expect(arm?.joints[0]?.gravity).toEqual({ scale: 0.9, offset_nm: 0.1 })
    expect(arm?.gripper).toEqual({ kp: 0.1, kd: 0.05, assist })
  })

  it('edits a copy, so the change is counted against what the controller runs', () => {
    const current = savedTuning(wire, 'joint')
    const draft = withField(
      withField(current, 0, { joint: 1, key: 'offset_nm' }, 0.3),
      0,
      { gripper: 'stiffness_nm_per_m' },
      60
    )
    expect(current[0]?.joints[1]?.gravity.offset_nm).toBe(0)
    expect(draft[0]?.gripper?.assist.stiffness_nm_per_m).toBe(60)
    expect(changedCount(current, draft)).toBe(2)
  })

  it('offers leader_follower only to a workcell with leader arms, as the robot holds it only then', () => {
    expect(savedControllers(wire)).toEqual(['joint', 'ee_pose'])
    const [follower] = wire.robot.arms
    const withLeader = { ...wire, robot: { ...wire.robot, arms: [follower, { ...follower, role: 'leader' }] } }
    expect(savedControllers(withLeader as WorkcellWire)).toEqual(['joint', 'ee_pose', 'leader_follower'])
  })
})

describe('a preset in a line', () => {
  it('spans each gain over every joint, and says a speed only when every joint has one', () => {
    const joint = (kp: number, kd: number, max_dps: number | null) => ({ kp, kd, max_dps })
    const arms = [
      {
        variant: 'openarm/v2',
        role: 'follower',
        joints: [joint(20, 1.2, 90), joint(60.04, 1.2, 180)],
        tcp_max_mps: 0.5,
      },
    ]
    expect(armPresetLine({ arms })).toBe('kp 20–60 · kd 1.2 · ≤ 90–180 °/s · tool ≤ 0.5 m/s')
    arms[0]!.joints[1]!.max_dps = null
    expect(armPresetLine({ arms })).toBe('kp 20–60 · kd 1.2 · tool ≤ 0.5 m/s')
    const grip = { max_torque_nm: 2, stiffness_nm_per_m: 30, opening_scale: 1, shut_torque_nm: 0.25 }
    expect(gripperPresetLine({ kp: 8, kd: 0.3, assist: grip })).toBe(
      'kp 8 · kd 0.3 · max 2 N·m · stiffness 30 N·m/m · opening 1× · shut 0.25 N·m'
    )
  })
})
