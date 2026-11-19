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

/** Whether `wire`'s followers end in an external gripper: something the customer's own code drives, a hand say. */
export function hasExternalGripper(wire: WorkcellWire | null | undefined): boolean {
  return (wire?.robot.arms ?? []).some((arm) => arm.role === 'follower' && externalGripperOf(arm) !== null)
}

/**
 * `arms` as the preset ships them, or with every follower ending in an external gripper: the one the `saved` arm of
 * the same name and model carries, with its CAN IDs and weight, else one of neither until they are given.
 */
export function withGripper(arms: ArmWire[], saved: WorkcellWire | null, external: boolean): ArmWire[] {
  if (!external) return arms
  return arms.map((arm) => {
    if (arm.role !== 'follower') return arm
    const kept = saved?.robot.arms.find(
      (candidate) =>
        candidate.name === arm.name &&
        candidate.description.family === arm.description.family &&
        candidate.description.version === arm.description.version
    )
    const gripper: ExternalGripper = (kept && externalGripperOf(kept)) ?? {
      can_ids: [],
      inertial: { mass_kg: 0, com_m: [0, 0, 0], inertia_kgm2: [0, 0, 0, 0, 0, 0] },
    }
    return { ...arm, description: { ...arm.description, gripper: { external: gripper } } }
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

/** The ways teleop drives the arms, by the driver that does it. */
export type Control = 'quest' | 'leader_follower' | 'keyboard'

/** Who drives the arms once the robot is up: teleop, the policy, or both, DAgger: the policy first and teleop
 * intervening, taking over to correct it. */
export type Drives = Schemas['Drives']

/** The card Change mode offers for a deployed policy, beside the teleop controls; DAgger is a switch under it. */
export const POLICY = {
  id: 'policy',
  label: 'Deploy a policy',
  description: 'Your program drives the arms, from the robot’s computer or another',
} as const

/** Each teleop control as Change mode offers it. */
export const CONTROLS: { id: Control; label: string; description: string }[] = [
  { id: 'quest', label: 'Quest teleop', description: 'Meta Quest headset and controllers' },
  {
    id: 'leader_follower',
    label: 'Leader–Follower',
    description: 'Move the leader arms by hand, and the followers mirror them',
  },
  { id: 'keyboard', label: 'Web controls', description: 'Keyboard and mouse, right in the web app' },
]

/** What Activate brings the robot up on, as Change mode offers it: the drives on the CAN ports, or the sim. */
export const SOURCES: { sim: boolean; label: string; description: string }[] = [
  { sim: false, label: 'Hardware', description: 'The arms on the CAN interfaces of the robot’s computer' },
  { sim: true, label: 'Sim', description: 'The robot in a simulated world; nothing real moves' },
]

/** The controller a policy's command names. */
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

/** The control whose preset a control runs on: the keyboard, or the policy alone, drives the followers, as the
 * headset does. */
export function presetControl(control: Control | null): Control {
  return control === null || control === 'keyboard' ? 'quest' : control
}

/** The driver the operator chose and its options, as `GET /preferences` keeps them. */
export interface DriverPreference {
  driver?: string | null
  options?: Record<string, unknown> | null
  drives?: Drives | null
}

/** Who drives as `preference` says, a saved remote driver, which an older release offered for a policy, as the
 * policy. */
export function drivesOf(preference: DriverPreference): Drives {
  return preference.driver === 'remote' ? 'policy' : (preference.drives ?? 'teleop')
}

/** What the page calls each family of arms, in the order Change mode offers them, and how it writes a version of one:
 * `null` where its versions are not what a customer knows it by, as the OpenYAM's, which are its base plate's two
 * orientations. `arrangements` where the family stands as a single arm or a pair, so a robot's name says which. */
const FAMILIES: Record<
  string,
  { label: string; version: ((version: number) => string) | null; arrangements: boolean }
> = {
  openarm: { label: 'OpenARM', version: (version) => `${version}.0`, arrangements: false },
  openyam: { label: 'OpenYAM', version: null, arrangements: true },
}

/** The families in the order Change mode offers them; one not named here comes last. */
export const FAMILY_ORDER = Object.keys(FAMILIES)

/** A family as the page writes it, e.g. `OpenYAM`. */
export function familyLabel(family: string): string {
  return FAMILIES[family]?.label ?? family
}

/** A version of a family as the page writes it, e.g. `2.0` of the OpenARM; `null` for a family not known by its
 * versions, as the OpenYAM. */
export function versionLabel(family: string, version: number): string | null {
  const known = FAMILIES[family]
  if (known === undefined) return `v${version}`
  return known.version === null ? null : known.version(version)
}

/** A family and version as a customer knows it, e.g. `OpenARM 2.0` or `OpenYAM`. */
export function robotName(family: string, version: number): string {
  return [familyLabel(family), versionLabel(family, version)].filter((part) => part !== null).join(' ')
}

/** An arm's variant, `openyam/v2`, as a customer knows it, `OpenYAM`; one that is not `family/vN` as it is. */
export function variantLabel(variant: string): string {
  const parts = /^([^/]+)\/v(\d+)$/.exec(variant)
  return parts === null ? variant : robotName(parts[1]!, Number(parts[2]))
}

// What the page calls each gripper, by its family: there is one of each, so none is named by its version.
const GRIPPERS: Record<string, string> = {
  'anvil-gripper': 'Anvil gripper',
  'yam-linear-gripper': 'Linear gripper',
  'leader-handle': 'Leader handle',
}

/** A gripper, `anvil-gripper/v1`, as a customer knows it, `Anvil gripper`: its family's name, never its version. */
export function gripperLabel(gripper: string): string {
  const family = gripper.split('/')[0]!
  return GRIPPERS[family] ?? family.replaceAll('-', ' ').replace(/^./, (first) => first.toUpperCase())
}

// TODO: confirm the parallel/perpendicular naming against a v1 and a v2 unit on the bench; read off the URDFs only.
/**
 * How an OpenYAM's base plate sits on the table, by the version its motors are flashed as: v2's plate runs across the
 * arm's reach at zero, so with the arm reaching in from the table's edge the plate's long side lies along that edge;
 * v1's runs along the reach, pointing into the table. Along the edge is the mount we recommend. `short` is its chip.
 */
export const OPENYAM_MOUNTS: { version: number; id: 'parallel' | 'perpendicular'; label: string; short: string }[] = [
  { version: 2, id: 'parallel', label: "Along the table's edge", short: "Along table's edge" },
  { version: 1, id: 'perpendicular', label: 'Pointing into the table', short: 'Into table' },
]

/** How many followers a robot stands, as the page writes it. */
export function arrangementLabel(followers: number): string {
  return followers === 1 ? 'Single' : followers === 2 ? 'Bimanual' : `${followers} arms`
}

/** A workcell as the command center shows it: the robot its followers are, the control teleop drives it with, `null`
 * when the policy alone drives, and whether a policy drives it. `robot` names the family, version and follower count
 * as one key. */
export interface Mode {
  robot: string
  family: string
  version: number
  followers: number
  robotLabel: string
  robotDescription: string
  control: Control | null
  policy: boolean
}

/**
 * The mode a workcell is: teleop by the leader arms on a workcell with them, else by the headset, or by the keyboard
 * where `preference` chose it; and a policy beside it, or in its place, where `preference` says so.
 */
export function modeOf(wire: WorkcellWire, preference: DriverPreference = {}): Mode {
  const followers = wire.robot.arms.filter((arm) => arm.role === 'follower')
  const first = followers[0] ?? wire.robot.arms[0]
  const family = first?.description.family ?? 'unknown'
  const version = first?.description.version ?? 0
  // A pair of a family that also stands alone is named a bimanual one; one arm, or a family always a pair, by its name.
  const bimanual = FAMILIES[family]?.arrangements === true && followers.length === 2
  return {
    robot: `${family}-${version}-${followers.length}`,
    family,
    version,
    followers: followers.length,
    robotLabel: `${bimanual ? 'Bimanual ' : ''}${robotName(family, version)}`,
    robotDescription: armsDescription(wire),
    ...controlOf(wire, preference),
  }
}

/** `mode`'s control, by name: its teleop control, or the policy, with DAgger and the teleop intervening with it. */
export function controlLabel(mode: Mode): string {
  const teleop = CONTROLS.find((candidate) => candidate.id === mode.control)?.label
  if (teleop === undefined) return 'Policy'
  return mode.policy ? `Policy · DAgger with ${teleop}` : teleop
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

function controlOf(wire: WorkcellWire, preference: DriverPreference): Pick<Mode, 'control' | 'policy'> {
  const drives = drivesOf(preference)
  if (drives === 'policy') return { control: null, policy: true }
  const policy = drives === 'both'
  if (wire.robot.arms.some((arm) => arm.role === 'leader')) return { control: 'leader_follower', policy }
  return { control: preference.driver === 'keyboard' ? 'keyboard' : 'quest', policy }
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

/**
 * Saves what `change` makes of the workcell saved now, read again rather than taken from a copy read earlier, so a save
 * from one page keeps what another saved since.
 */
export async function updateWorkcell(change: (saved: WorkcellWire) => WorkcellWire): Promise<void> {
  const saved = (await call(client.GET('/api/v1/workcell'))) as WorkcellWire
  await call(client.PUT('/api/v1/workcell', { body: change(saved) }))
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

// Each preset's robot as the page draws it, asked once per page load: presets are compiled into the SDK.
const presetRobots = new Map<string, Promise<{ urdf: string; joints: Schemas['UrdfJoint'][] }>>()

/** The preset `name`'s composed URDF and its moving joints, fetched once per page load; asked again after a failure. */
export function presetRobot(name: string): Promise<{ urdf: string; joints: Schemas['UrdfJoint'][] }> {
  let robot = presetRobots.get(name)
  if (robot === undefined) {
    const path = { params: { path: { name } } }
    robot = Promise.all([
      fetch(`/api/v1/workcell/presets/${name}/urdf`).then(async (reply) => {
        if (!reply.ok) throw new Error(`GET /workcell/presets/${name}/urdf answered ${reply.status}`)
        return reply.text()
      }),
      call(client.GET('/api/v1/workcell/presets/{name}/urdf/joints', path)),
    ]).then(([urdf, joints]) => ({ urdf, joints }))
    robot.catch(() => presetRobots.delete(name))
    presetRobots.set(name, robot)
  }
  return robot
}
