import { describe, expect, it } from 'vitest'

import {
  armPresetLine,
  changedCount,
  gripperPresetLine,
  savedTuning,
  settingsPatch,
  holdsArmPreset,
  holdsGripperPreset,
  sameCalibration,
  tunedArms,
  withArmPreset,
  withGripperPreset,
  withField,
  withRestPosture,
  type ControllerSettings,
  type IkParams,
  savedWith,
} from './tuning'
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
              max_dps: [90, 90],
              tcp_max_mps: 1.5,
              ik: { rest_pose_deg: [0, 45, 0] },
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

  it('saves an edit made with the robot down where the next Activate reads it, each field in its own place', () => {
    let edited = savedTuning(wire, 'ee_pose')
    for (const [field, value] of [
      [{ joint: 0, key: 'kp' }, 7],
      [{ joint: 0, key: 'scale' }, 0.9],
      [{ joint: 0, key: 'max_dps' }, 33],
      [{ speed: 'tcp_max_mps' }, 0.4],
      [{ gripper: 'stiffness_nm_per_m' }, 12],
      [{ joint: 1, key: 'rest_deg' }, 30],
    ] as const) {
      edited = withField(edited, 0, field, value)
    }
    const saved = savedWith(wire, 'ee_pose', edited)
    expect(savedTuning(saved, 'ee_pose')).toEqual(edited)
    expect(savedTuning(saved, 'joint')[0]?.joints[0]?.kp).toBe(savedTuning(wire, 'joint')[0]?.joints[0]?.kp)
  })
})

describe("ee_pose's rest posture", () => {
  it('reads in as degrees per chain joint and goes back into the IK it came from, the tuning sent without it', () => {
    const [arm] = savedTuning(wire, 'ee_pose')
    const otherSlots = [0.5, 0.25]
    const ik = { max_iterations: 50, rest_poses: [0, -Math.PI / 18, ...otherSlots] } as IkParams
    const settings = { tuning: [arm ?? null, null], ik: [ik, null] } as ControllerSettings
    const read = withRestPosture(settings)
    expect(read[0]?.rest_deg).toEqual([0, -10])

    const patch = settingsPatch(withField(read, 0, { joint: 0, key: 'rest_deg' }, 90), settings)
    expect(patch.tuning[0]).not.toHaveProperty('rest_deg')
    expect(patch.ik?.[0]).toEqual({ max_iterations: 50, rest_poses: [Math.PI / 2, -Math.PI / 18, ...otherSlots] })
    expect(patch.ik?.[1]).toBeNull()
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
    const leader = { variant: 'openarm/v2', role: 'leader', joints: [joint(0, 0, null)], tcp_max_mps: 1.5 }
    expect(armPresetLine({ arms: [...arms, leader] })).toBe('kp 20–60 · kd 1.2 · tool ≤ 0.5 m/s')
    const grip = { max_torque_nm: 2, stiffness_nm_per_m: 30, opening_scale: 1, shut_torque_nm: 0.25 }
    expect(gripperPresetLine({ kp: 8, kd: 0.3, assist: grip, arms: {} })).toBe(
      'kp 8 · kd 0.3 · max 2 N·m · stiffness 30 N·m/m · opening 1× · shut 0.25 N·m'
    )
    const apart = { right: { kp: 8, kd: 0.3, assist: { ...grip, max_torque_nm: 1 } } }
    expect(gripperPresetLine({ kp: 8, kd: 0.3, assist: grip, arms: apart })).toContain('max 1–2 N·m')
  })
})

describe('a preset over a tuning', () => {
  it('writes what it holds over each arm, and is held only by a tuning that runs exactly that', () => {
    const tuning = savedTuning(wire, 'ee_pose')
    const soft = { kp: 12, kd: 0.8, max_dps: 60 }
    const arms = { on_arms: [{ variant: 'openarm/v2', role: 'follower', joints: [soft, soft], tcp_max_mps: null }] }
    const staged = withArmPreset(tuning, arms)
    expect(staged[0]?.joints.map((gains) => gains.kp)).toEqual([12, 12])
    // A speed the preset states none of is left as the arm has it.
    expect(staged[0]?.speed).toEqual({ max_dps: [60, 60], tcp_max_mps: 1.5 })
    // The gravity correction is the robot's own, which no preset touches.
    expect(sameCalibration(staged, tuning)).toBe(true)
    expect([holdsArmPreset(staged, arms), holdsArmPreset(tuning, arms)]).toEqual([true, false])
    // A preset that holds nothing for this robot's arms is held by no tuning of them.
    expect(holdsArmPreset(tuning, { on_arms: [null] })).toBe(false)

    const grip = { on_arms: [{ kp: 0.1, kd: 0.05, assist: { ...assist, max_torque_nm: 0.5 } }] }
    const gentle = withGripperPreset(staged, grip)
    expect([holdsGripperPreset(gentle, grip), holdsGripperPreset(staged, grip)]).toEqual([true, false])
    expect(tunedArms(gentle)[0]).toEqual({
      joints: [
        { kp: 12, kd: 0.8 },
        { kp: 12, kd: 0.8 },
      ],
      speed: { max_dps: [60, 60], tcp_max_mps: 1.5 },
      gripper: { kp: 0.1, kd: 0.05, assist: { ...assist, max_torque_nm: 0.5 } },
    })
  })
})
