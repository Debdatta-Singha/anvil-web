import { ApiError, call, client, type Schemas } from './client'

/** One arm of a workcell's wire JSON, as much of it as the page reads. */
export interface ArmWire {
  name: string
  bus: string
  role: 'follower' | 'leader'
  side: 'left' | 'right' | null
  bus_overridden?: boolean
  description: { family: string; version: number; joints: unknown[]; gripper?: unknown }
}

/**
 * A gripper the stack does not drive, as the wire states one in place of a description's: the customer's own, which
 * their code drives on the arm's bus on `can_ids`, its weight carried on the arm's hand.
 */
export interface ExternalGripper {
  can_ids: number[]
  inertial: { mass_kg: number; com_m: number[]; inertia_kgm2: number[] }
}

/** The external gripper `arm` carries; `null` for one the stack drives. */
export function externalGripperOf(arm: ArmWire): ExternalGripper | null {
  return (arm.description.gripper as { external?: ExternalGripper } | undefined)?.external ?? null
}

/**
 * `arms` carrying the external gripper the `saved` arm of the same name and model carries, so a robot or its ports
 * chosen again keeps a gripper bolted onto it, as it keeps the cameras.
 */
export function keepExternalGrippers(arms: ArmWire[], saved: WorkcellWire | null): ArmWire[] {
  return arms.map((arm) => {
    const kept = saved?.robot.arms.find(
      (candidate) =>
        candidate.name === arm.name &&
        candidate.description.family === arm.description.family &&
        candidate.description.version === arm.description.version
    )
    const external = kept && externalGripperOf(kept)
    return external ? { ...arm, description: { ...arm.description, gripper: { external } } } : arm
  })
}

/** A camera of a workcell, as `PUT /workcell` takes it (`CameraConfig`). */
export interface CameraConfig {
  name: string
  device: string
  mode: Schemas['Mode']
  role: Schemas['CameraRole']
  /** The robot link it rides on, one of `GET /workcell/camera-links`, which the sim renders as it; `null` on none. */
  link: string | null
  /** The lens fitted to it, one of `GET /workcell/lenses`. */
  lens: Schemas['Lens']
  /** The camera's own settings written when it opens, by the key `GET /cameras/devices/controls` gives each. */
  controls?: Record<string, number>
}

// The mode a camera is set up in, where its device offers it: small enough for every camera on a box.
const PREFERRED_MODE = { width_px: 640, height_px: 480 }

/** The mode a camera starts in among those its device `offered`: the preferred size, else the first offered. */
export function defaultMode(offered: Schemas['Mode'][]): Schemas['Mode'] {
  const preferred = offered.find(
    (mode) => mode.width_px === PREFERRED_MODE.width_px && mode.height_px === PREFERRED_MODE.height_px
  )
  return preferred ?? offered[0] ?? { ...PREFERRED_MODE, fps: 30 }
}

/** A workcell's wire JSON, as `GET /workcell` gives it and `PUT /workcell` takes it; the rest passes through. */
export interface WorkcellWire {
  robot: { arms: ArmWire[]; [key: string]: unknown }
  cameras: unknown[]
  [key: string]: unknown
}

/** The ways the arms are driven, by the driver that does it. */
export type Control = 'quest' | 'leader_follower' | 'remote' | 'keyboard'

/** Each control as Change mode offers it. */
export const CONTROLS: { id: Control; label: string; description: string }[] = [
  { id: 'quest', label: 'Quest teleop', description: 'Meta Quest headset and controllers' },
  { id: 'leader_follower', label: 'Leader–follower', description: 'Leader arms moved by hand' },
  { id: 'remote', label: 'Remote', description: 'A program on another machine sends commands' },
  { id: 'keyboard', label: 'Keyboard & mouse', description: 'Fly the gripper from this page' },
]

/** What Activate brings the robot up on, as Change mode offers it: the drives on the CAN ports, or the sim. */
export const SOURCES: { sim: boolean; label: string; description: string }[] = [
  { sim: false, label: 'Hardware', description: 'The arms on this box’s CAN ports' },
  { sim: true, label: 'Sim', description: 'The robot in a simulated world; nothing real moves' },
]

/** The controller a remote program commands, as the remote driver's options name it. */
export type RemoteController = 'ee_pose' | 'joint' | 'joint_trajectory'

export const REMOTE_CONTROLLERS: { id: RemoteController; label: string; description: string }[] = [
  { id: 'ee_pose', label: 'End-effector pose', description: 'A gripper pose per arm, solved through IK and paced' },
  { id: 'joint', label: 'Joint', description: 'A position per joint, tracked as sent: send small steps' },
  {
    id: 'joint_trajectory',
    label: 'Joint trajectory',
    description: 'Timed waypoints for every joint, sent once and played through',
  },
]

/** The control whose preset a control runs on: a remote program or the keyboard drives the followers, as the headset
 * does. */
export function presetControl(control: Control): Control {
  return control === 'remote' || control === 'keyboard' ? 'quest' : control
}

/** The driver the operator chose and its options, as `GET /preferences` keeps them. */
export interface DriverPreference {
  driver?: string | null
  options?: Record<string, unknown> | null
}

/** What the page calls each family of arms, in the order Change mode offers them, and how it writes a version of one.
 * `arrangements` where the family stands as a single arm or a pair, so a robot's name says which. */
const FAMILIES: Record<string, { label: string; version: (version: number) => string; arrangements: boolean }> = {
  openarm: { label: 'OpenARM', version: (version) => `${version}.0`, arrangements: false },
  openyam: { label: 'OpenYAM', version: (version) => `v${version}`, arrangements: true },
}

/** The families in the order Change mode offers them; one not named here comes last. */
export const FAMILY_ORDER = Object.keys(FAMILIES)

/** A family as the page writes it, e.g. `OpenYAM`. */
export function familyLabel(family: string): string {
  return FAMILIES[family]?.label ?? family
}

/** A version of a family as the page writes it, e.g. `2.0` of the OpenARM and `v2` of the OpenYAM. */
export function versionLabel(family: string, version: number): string {
  return FAMILIES[family]?.version(version) ?? `v${version}`
}

// TODO: confirm the parallel/perpendicular naming against a v1 and a v2 unit on the bench; read off the URDFs only.
/**
 * How an OpenYAM's base plate sits on the table, by the version its motors are flashed as: v2's plate runs across the
 * arm's reach at zero, so with the arm reaching in from the table's edge the plate lies along that edge; v1's runs
 * along the reach, square to it. Parallel is the mount we recommend.
 */
export const OPENYAM_MOUNTS: { version: number; id: 'parallel' | 'perpendicular'; label: string }[] = [
  { version: 2, id: 'parallel', label: 'Parallel to the table edge' },
  { version: 1, id: 'perpendicular', label: 'Perpendicular to the table edge' },
]

/** The mount a version of a family stands for, as the page writes it; `null` for a family whose versions are not
 * mounts. */
export function mountLabel(family: string, version: number): string | null {
  if (family !== 'openyam') return null
  return OPENYAM_MOUNTS.find((mount) => mount.version === version)?.label ?? null
}

/** How many followers a robot stands, as the page writes it. */
export function arrangementLabel(followers: number): string {
  return followers === 1 ? 'Single' : followers === 2 ? 'Bimanual' : `${followers} arms`
}

/** A workcell as the command center shows it: the robot its followers are, the control that drives it, and for a
 * remote program the controller it commands. `robot` names the family, version and follower count as one key. */
export interface Mode {
  robot: string
  family: string
  version: number
  followers: number
  robotLabel: string
  robotDescription: string
  control: Control
  remote: RemoteController | null
}

/**
 * The mode a workcell is: a workcell with leader arms is driven by them, one of followers only by the headset, or by
 * a remote program where `preference` chose the remote driver.
 */
export function modeOf(wire: WorkcellWire, preference: DriverPreference = {}): Mode {
  const followers = wire.robot.arms.filter((arm) => arm.role === 'follower')
  const first = followers[0] ?? wire.robot.arms[0]
  const family = first?.description.family ?? 'unknown'
  const version = first?.description.version ?? 0
  const arrangement = FAMILIES[family]?.arrangements ? ` ${arrangementLabel(followers.length).toLowerCase()}` : ''
  return {
    robot: `${family}-${version}-${followers.length}`,
    family,
    version,
    followers: followers.length,
    robotLabel: `${familyLabel(family)} ${versionLabel(family, version)}${arrangement}`,
    robotDescription: armsDescription(wire),
    ...controlOf(wire, preference),
  }
}

const COUNTS = ['No', 'One', 'Two', 'Three', 'Four']

/** Every arm a workcell stands, leaders too, so two arms on the box never read as one. */
function armsDescription(wire: WorkcellWire): string {
  const arms = wire.robot.arms
  const leaders = arms.filter((arm) => arm.role === 'leader').length
  const followers = arms.length - leaders
  const dof = arms[0]?.description.joints.length ?? 0
  const all = `${COUNTS[arms.length] ?? arms.length} ${dof}-DoF arm${arms.length === 1 ? '' : 's'}`
  if (leaders === 0) return followers === 2 ? `${all}, left and right` : all
  return leaders === 1 ? `${all}: a leader and a follower` : `${all}: a leader for each of ${followers} followers`
}

function controlOf(wire: WorkcellWire, preference: DriverPreference): Pick<Mode, 'control' | 'remote'> {
  if (wire.robot.arms.some((arm) => arm.role === 'leader')) return { control: 'leader_follower', remote: null }
  if (preference.driver === 'keyboard') return { control: 'keyboard', remote: null }
  if (preference.driver !== 'remote') return { control: 'quest', remote: null }
  const chosen = preference.options?.controller
  const remote = REMOTE_CONTROLLERS.find((controller) => controller.id === chosen)?.id ?? 'ee_pose'
  return { control: 'remote', remote }
}

/** The saved workcell, `null` while none has been saved. */
export async function savedWorkcell(): Promise<WorkcellWire | null> {
  try {
    return (await call(client.GET('/api/v1/workcell'))) as WorkcellWire
  } catch (error) {
    if (error instanceof ApiError && error.code === 'no_workcell') return null
    throw error
  }
}

/** One preset, by its name, with the shape the SDK builds it from and the mode it is. */
export interface Preset {
  name: string
  shape: Schemas['PresetShape']
  wire: WorkcellWire
  mode: Mode
}

/** Every preset the SDK ships, in the order it lists them. */
export async function presets(): Promise<Preset[]> {
  const shapes = await call(client.GET('/api/v1/workcell/presets'))
  return Promise.all(
    shapes.map(async (shape) => {
      const wire = (await call(
        client.GET('/api/v1/workcell/presets/{name}', { params: { path: { name: shape.name } } })
      )) as WorkcellWire
      return { name: shape.name, shape, wire, mode: modeOf(wire) }
    })
  )
}
