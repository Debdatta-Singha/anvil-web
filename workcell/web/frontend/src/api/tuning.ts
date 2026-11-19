import { call, client, type Schemas } from './client'
import type { ArmWire, WorkcellWire } from './workcell'

/** Every profile and the arm and gripper presets they are made of, judged against the workcell, as `GET
 * /tuning/profiles` gives them. */
export type TuningProfiles = Schemas['TuningProfiles']
export type TuningProfile = Schemas['TuningProfileView']
export type ArmPreset = Schemas['ArmPresetView']
export type GripperPreset = Schemas['GripperPresetView']

export const loadProfiles = () => call(client.GET('/api/v1/tuning/profiles'))

/** The profiles of `controller`, the ones that fit the workcell first, each list as it was saved. */
export function profilesOf(view: TuningProfiles | undefined, controller: string): TuningProfile[] {
  const own = (view?.profiles ?? []).filter((profile) => profile.controller === controller)
  return [...own.filter((profile) => profile.unfit === null), ...own.filter((profile) => profile.unfit !== null)]
}

/** The arm presets of `controller`, the ones that fit the workcell first. */
export function armPresetsOf(view: TuningProfiles | undefined, controller: string): ArmPreset[] {
  const own = (view?.arm_presets ?? []).filter((preset) => preset.controller === controller)
  return [...own.filter((preset) => preset.unfit === null), ...own.filter((preset) => preset.unfit !== null)]
}

/** Every gripper preset, the ones for a gripper the workcell carries first. */
export function gripperPresetsOf(view: TuningProfiles | undefined): GripperPreset[] {
  const all = view?.gripper_presets ?? []
  return [...all.filter((preset) => preset.fits), ...all.filter((preset) => !preset.fits)]
}

/** A number as a preset's line shows it: three significant figures, no trailing zeros. */
export function gainText(value: number): string {
  return String(Number(value.toPrecision(3)))
}

/** `low` alone when the two are the same, else `low–high`. */
function spanText(values: number[]): string {
  const low = Math.min(...values)
  const high = Math.max(...values)
  return low === high ? gainText(low) : `${gainText(low)}–${gainText(high)}`
}

/**
 * An arm preset in a line: each gain's span over every joint of its followers, or of every arm where it holds none,
 * their fastest speeds, and the arms it holds apart from their kind; a leader, moved by hand, says nothing of how the
 * robot drives.
 */
export function armPresetLine(preset: Pick<ArmPreset, 'arms'>): string {
  const followers = preset.arms.filter((arm) => arm.role !== 'leader')
  const arms = followers.length > 0 ? followers : preset.arms
  const joints = arms.flatMap((arm) => arm.joints)
  if (joints.length === 0) return 'no joints'
  const parts = [`kp ${spanText(joints.map((joint) => joint.kp))}`, `kd ${spanText(joints.map((joint) => joint.kd))}`]
  const speeds = joints.map((joint) => joint.max_dps)
  if (speeds.every((speed) => speed !== null && speed !== undefined))
    parts.push(`≤ ${spanText(speeds as number[])} °/s`)
  const tcp = arms.map((arm) => arm.tcp_max_mps)
  if (tcp.every((speed) => speed !== null && speed !== undefined)) parts.push(`tool ≤ ${spanText(tcp as number[])} m/s`)
  const apart = preset.arms.flatMap((arm) => (arm.arm ? [arm.arm] : []))
  if (apart.length > 0) parts.push(`${apart.join(', ')} tuned apart`)
  return parts.join(' · ')
}

/**
 * A gripper preset in a line: each setting's span over the preset and every arm it holds apart, its gains unitless as
 * the arm's line has them, every grip assist setting with its unit, and the arms it holds apart.
 */
export function gripperPresetLine(preset: Pick<GripperPreset, 'kp' | 'kd' | 'assist' | 'arms'>): string {
  const settings = [preset, ...Object.values(preset.arms)].map(
    (one): Record<string, number | undefined> => ({ kp: one.kp, kd: one.kd, ...one.assist })
  )
  const parts = GRIPPER_FIELDS.flatMap(({ key, short, unit }) => {
    const values = settings.flatMap((one) => one[key] ?? [])
    if (values.length === 0) return []
    const suffix = key === 'kp' || key === 'kd' ? '' : unit === '×' ? '×' : ` ${unit}`
    return [`${short} ${spanText(values)}${suffix}`]
  })
  const apart = Object.keys(preset.arms)
  if (apart.length > 0) parts.push(`${apart.join(', ')} tuned apart`)
  return parts.join(' · ')
}

/** One chain joint's gains and gravity correction, as a controller's settings carry them (`JointGains`). */
export interface JointGains {
  kp: number
  kd: number
  gravity: { scale: number; offset_nm: number }
}

/** The gripper's force law (`GripAssist`). */
export interface GripAssist {
  max_torque_nm: number
  stiffness_nm_per_m: number
  opening_scale: number
  shut_torque_nm: number
}

/** The gripper motor's gains and grip assist (`GripperTuning`); its width map is geometry, not tuning. */
export interface GripperTuning {
  kp: number
  kd: number
  assist: GripAssist
  map?: unknown
}

/** What the tick clamps an arm to (`JointGuards`): `null` is a guard that is off. */
export interface JointGuards {
  max_kp: number[] | null
  max_kd: number[] | null
  gain_slew_ns: number | null
  limits: LimitGuards
}

/** Which of the limits an arm's description states its targets are held to (`LimitGuards`). */
export interface LimitGuards {
  position: boolean
}

/**
 * How fast a controller moves an arm's targets (`SpeedLimits`): each chain joint's, degrees per second, `null` up to
 * each joint's top speed, and the tool frame's, meters per second, `null` any.
 */
export interface SpeedLimits {
  max_dps: number[] | null
  tcp_max_mps: number | null
}

/**
 * One arm's tuning (`ArmTuning`), chain joints only, and under `ee_pose` the rest posture its IK leans toward, which
 * the controller's settings carry beside the tuning, in `ik`: the page reads it in with `withRestPosture` and sends it
 * back with `settingsPatch`.
 */
export interface ArmTuning {
  joints: JointGains[]
  gripper: GripperTuning | null
  speed: SpeedLimits
  guards: JointGuards | null
  /** Each chain joint's rest posture as this arm sees it, degrees; absent for a controller that solves no IK. */
  rest_deg?: number[]
}

/** The IK parameters `ee_pose` runs an arm with (`IkParams`): of them the page edits only the rest posture. */
export interface IkParams {
  /** Radians, one per slot the solver has room for, the arm's chain joints first. */
  rest_poses: number[]
  [key: string]: unknown
}

/** A controller's settings as `GET /controllers/{c}/settings` gives them: one tuning per arm, the rest as is. */
export interface ControllerSettings {
  tuning: (ArmTuning | null)[]
  /** `ee_pose`'s alone: one set of IK parameters per arm slot. */
  ik?: (IkParams | null)[]
  [key: string]: unknown
}

// Degrees as the page shows a rest posture: radians read back, rounded off the float noise of the conversion.
const restDeg = (rad: number) => Math.round(((rad * 180) / Math.PI) * 1e6) / 1e6

/** `settings`' tuning, each arm carrying its IK rest posture in degrees where the controller solves IK. */
export function withRestPosture(settings: ControllerSettings): (ArmTuning | null)[] {
  return settings.tuning.map((arm, armIndex) => {
    const ik = settings.ik?.[armIndex]
    if (arm === null || ik === null || ik === undefined) return arm
    return { ...arm, rest_deg: ik.rest_poses.slice(0, arm.joints.length).map(restDeg) }
  })
}

/**
 * What Apply sends for `draft`: its tuning as the controller takes it, and where `settings` carry IK, each arm's IK
 * parameters as they are but for the rest posture `draft` states, the slots past its chain left as they were.
 */
export function settingsPatch(
  draft: (ArmTuning | null)[],
  settings: ControllerSettings
): Pick<ControllerSettings, 'tuning' | 'ik'> {
  const tuning = draft.map((arm) => {
    if (arm === null) return null
    const sent = { ...arm }
    delete sent.rest_deg
    return sent
  })
  if (settings.ik === undefined) return { tuning }
  const ik = settings.ik.map((params, armIndex) => {
    const rest = draft[armIndex]?.rest_deg
    if (params === null || rest === undefined) return params
    const restPoses = [...params.rest_poses]
    rest.forEach((deg, joint) => (restPoses[joint] = (deg * Math.PI) / 180))
    return { ...params, rest_poses: restPoses }
  })
  return { tuning, ik }
}

/** What the page calls each controller. */
const CONTROLLER_LABELS: Record<string, string> = {
  joint: 'Joint',
  joint_trajectory: 'Joint trajectory',
  ee_pose: 'End-effector pose',
  leader_follower: 'Leader–follower',
}

export function controllerLabel(controller: string): string {
  return CONTROLLER_LABELS[controller] ?? controller
}

/** What the page says each controller is for, so the operator knows which one a run uses. */
export const CONTROLLER_USES: Record<string, string> = {
  joint: 'Holds the arms after Activate, and between motions.',
  joint_trajectory: 'Plays the homing, rehoming and dehoming runs.',
  ee_pose: 'Follows the end-effector pose the Quest, the keyboard or a program asks for, through IK.',
  leader_follower: 'Follows the leader arms, joint for joint.',
}

interface DescriptionTuning {
  joints: { name: string; gravity: { scale: number; offset_nm: number }; max_dps?: number | null }[]
  gripper?: { kp: number; kd: number; grip_assist: GripAssist } | { external: unknown }
  tuning?: Record<
    string,
    {
      joints: { kp: number; kd: number }[]
      max_dps: number[]
      tcp_max_mps: number
      /** `ee_pose`'s alone: the posture its IK leans each arm toward, degrees. */
      ik?: { rest_pose_deg: number[] }
    }
  >
}

function descriptionOf(arm: ArmWire): DescriptionTuning {
  return arm.description as unknown as DescriptionTuning
}

/**
 * The controllers the saved workcell's arms state a tuning section for, in the order the first arm lists them, less
 * `leader_follower` without leader arms: every description carries its section, but the robot holds it only with them.
 */
export function savedControllers(wire: WorkcellWire): string[] {
  const first = wire.robot.arms[0]
  if (first === undefined) return []
  const hasLeaders = wire.robot.arms.some((arm) => arm.role === 'leader')
  return Object.keys(descriptionOf(first).tuning ?? {}).filter((name) => hasLeaders || name !== 'leader_follower')
}

/**
 * The tuning the saved workcell states for `controller`, arm by arm in the workcell's order, as the next robot up
 * starts with it: each joint's gains and the speeds from the controller's section, the gravity corrections and the
 * gripper the arm's.
 * Guards are `null`, since the library derives them when it builds the controller.
 */
export function savedTuning(wire: WorkcellWire, controller: string): (ArmTuning | null)[] {
  return wire.robot.arms.map((arm) => {
    const description = descriptionOf(arm)
    const section = description.tuning?.[controller]
    if (section === undefined) return null
    const gripper = description.gripper
    return {
      joints: section.joints.map((gains, index) => ({
        kp: gains.kp,
        kd: gains.kd,
        gravity: description.joints[index]?.gravity ?? { scale: 1, offset_nm: 0 },
      })),
      gripper: gripper && 'kp' in gripper ? { kp: gripper.kp, kd: gripper.kd, assist: gripper.grip_assist } : null,
      speed: { max_dps: section.max_dps, tcp_max_mps: section.tcp_max_mps },
      guards: null,
      ...(section.ik ? { rest_deg: section.ik.rest_pose_deg.slice(0, section.joints.length) } : {}),
    }
  })
}

/**
 * `wire` with `tuning` written into it for `controller`, as `savedTuning` reads it back: each joint's gains, the
 * speeds and the IK rest posture into the controller's section, the gravity corrections and the gripper onto the arm. What the next Activate
 * starts with, set without the robot up.
 */
export function savedWith(wire: WorkcellWire, controller: string, tuning: (ArmTuning | null)[]): WorkcellWire {
  const next = structuredClone(wire)
  next.robot.arms.forEach((arm, index) => {
    const armTuning = tuning[index]
    const description = descriptionOf(arm)
    const section = description.tuning?.[controller]
    if (armTuning === null || armTuning === undefined || section === undefined) return
    armTuning.joints.forEach((gains, joint) => {
      const saved = section.joints[joint]
      if (saved !== undefined) Object.assign(saved, { kp: gains.kp, kd: gains.kd })
      const described = description.joints[joint]
      if (described !== undefined) described.gravity = { ...gains.gravity }
    })
    if (armTuning.speed.max_dps !== null) section.max_dps = [...armTuning.speed.max_dps]
    if (armTuning.speed.tcp_max_mps !== null) section.tcp_max_mps = armTuning.speed.tcp_max_mps
    const rest = armTuning.rest_deg
    if (rest !== undefined && section.ik) {
      section.ik.rest_pose_deg = section.ik.rest_pose_deg.map((deg, joint) => rest[joint] ?? deg)
    }
    const gripper = description.gripper
    if (armTuning.gripper !== null && gripper && 'kp' in gripper) {
      Object.assign(gripper, { kp: armTuning.gripper.kp, kd: armTuning.gripper.kd })
      gripper.grip_assist = { ...armTuning.gripper.assist }
    }
  })
  return next
}

/** Each chain joint's name for the arm at `armIndex` of the saved workcell, `joint N` where it names none. */
export function jointNames(wire: WorkcellWire | null | undefined, armIndex: number, count: number): string[] {
  const arm = wire?.robot.arms[armIndex]
  const named = arm ? descriptionOf(arm).joints : []
  return Array.from({ length: count }, (_, index) => named[index]?.name ?? `joint ${index + 1}`)
}

/**
 * Each chain joint's top speed for the arm at `armIndex` of the saved workcell, degrees per second, as its description
 * states it: the most its speed may be set to; `undefined` where it states none.
 */
export function topSpeeds(
  wire: WorkcellWire | null | undefined,
  armIndex: number,
  count: number
): (number | undefined)[] {
  const arm = wire?.robot.arms[armIndex]
  const joints = arm ? descriptionOf(arm).joints : []
  return Array.from({ length: count }, (_, index) => joints[index]?.max_dps ?? undefined)
}

/** A field of an arm's tuning the page edits, by its path inside one `ArmTuning`. */
export type TuningField =
  | { joint: number; key: 'kp' | 'kd' | 'scale' | 'offset_nm' | 'max_dps' | 'rest_deg' }
  | { gripper: 'kp' | 'kd' | keyof GripAssist }
  | { speed: 'tcp_max_mps' }

export function readField(arm: ArmTuning, field: TuningField): number | undefined {
  if ('speed' in field) return arm.speed.tcp_max_mps ?? undefined
  if ('joint' in field) {
    if (field.key === 'max_dps') return arm.speed.max_dps?.[field.joint]
    if (field.key === 'rest_deg') return arm.rest_deg?.[field.joint]
    const gains = arm.joints[field.joint]
    if (gains === undefined) return undefined
    return field.key === 'kp' || field.key === 'kd' ? gains[field.key] : gains.gravity[field.key]
  }
  const gripper = arm.gripper
  if (gripper === null) return undefined
  return field.gripper === 'kp' || field.gripper === 'kd' ? gripper[field.gripper] : gripper.assist[field.gripper]
}

/** `tuning` with one field of one arm set to `value`, the rest the same objects' copies. */
export function withField(
  tuning: (ArmTuning | null)[],
  armIndex: number,
  field: TuningField,
  value: number
): (ArmTuning | null)[] {
  const next = structuredClone(tuning)
  const arm = next[armIndex]
  if (arm === null || arm === undefined) return next
  if ('speed' in field) {
    arm.speed.tcp_max_mps = value
  } else if ('joint' in field) {
    const gains = arm.joints[field.joint]
    if (gains === undefined) return next
    if (field.key === 'max_dps') {
      if (arm.speed.max_dps !== null) arm.speed.max_dps[field.joint] = value
    } else if (field.key === 'rest_deg') {
      if (arm.rest_deg !== undefined) arm.rest_deg[field.joint] = value
    } else if (field.key === 'kp' || field.key === 'kd') gains[field.key] = value
    else gains.gravity[field.key] = value
  } else if (arm.gripper !== null) {
    if (field.gripper === 'kp' || field.gripper === 'kd') arm.gripper[field.gripper] = value
    else arm.gripper.assist[field.gripper] = value
  }
  return next
}

/** Every field of every arm, so the page counts how many an edit changed. */
export function fieldsOf(tuning: (ArmTuning | null)[]): { armIndex: number; field: TuningField }[] {
  const fields: { armIndex: number; field: TuningField }[] = []
  tuning.forEach((arm, armIndex) => {
    if (arm === null) return
    arm.joints.forEach((_, joint) => {
      for (const key of ['kp', 'kd', 'scale', 'offset_nm', 'max_dps'] as const) {
        fields.push({ armIndex, field: { joint, key } })
      }
      if (arm.rest_deg !== undefined) fields.push({ armIndex, field: { joint, key: 'rest_deg' } })
    })
    fields.push({ armIndex, field: { speed: 'tcp_max_mps' } })
    if (arm.gripper === null) return
    for (const key of ['kp', 'kd', 'max_torque_nm', 'stiffness_nm_per_m', 'opening_scale', 'shut_torque_nm'] as const) {
      fields.push({ armIndex, field: { gripper: key } })
    }
  })
  return fields
}

/** How many fields `draft` changed from `current`. */
export function changedCount(current: (ArmTuning | null)[], draft: (ArmTuning | null)[]): number {
  return fieldsOf(current).filter(({ armIndex, field }) => {
    const before = current[armIndex]
    const after = draft[armIndex]
    return before && after && readField(before, field) !== readField(after, field)
  }).length
}

/** Each of a gripper's settings a controller tunes: its name, a short one for a preset's line, its unit and what it does. */
export const GRIPPER_FIELDS: {
  key: 'kp' | 'kd' | 'max_torque_nm' | 'stiffness_nm_per_m' | 'opening_scale' | 'shut_torque_nm'
  label: string
  short: string
  unit: string
  help: string
}[] = [
  { key: 'kp', short: 'kp', label: 'kp', unit: 'N·m/rad', help: 'How hard the motor pulls toward its target angle.' },
  { key: 'kd', short: 'kd', label: 'kd', unit: 'N·m·s/rad', help: 'How much the motor damps its own speed.' },
  {
    key: 'max_torque_nm',
    short: 'max',
    label: 'Max torque',
    unit: 'N·m',
    help: 'How hard the gripper squeezes, and how fast it closes on nothing. Raise it for a firmer grip; lower it for fragile objects.',
  },
  {
    key: 'stiffness_nm_per_m',
    short: 'stiffness',
    label: 'Stiffness',
    unit: 'N·m/m',
    help: 'How sharply the jaws pull to the width asked for as they near it. Higher is snappier and lands closer; too high and the jaws buzz.',
  },
  {
    key: 'opening_scale',
    short: 'opening',
    label: 'Opening scale',
    unit: '×',
    help: 'How strong and fast opening is compared to closing: 1× is the same, 0.5× half as strong.',
  },
  {
    key: 'shut_torque_nm',
    short: 'shut',
    label: 'Shut torque',
    unit: 'N·m',
    help: 'The least squeeze held while told to close fully, so empty jaws stay shut and a held object does not slip.',
  },
]
