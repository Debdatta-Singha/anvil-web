import bracketPieces from '@/assets/setup/bracket-pieces.webp'
import cameraBarSetScrews from '@/assets/setup/camera-bar-set-screws.webp'
import cameraOnMount from '@/assets/setup/camera-on-mount.webp'
import devboxCanPorts from '@/assets/setup/devbox-can-ports.webp'
import devboxRear from '@/assets/setup/devbox-rear.webp'
import openarmGripperCable from '@/assets/setup/openarm-gripper-cable.webp'
import openarmGripperScrews from '@/assets/setup/openarm-gripper-screws.webp'
import openarmInBox from '@/assets/setup/openarm-in-box.webp'
import openarmPedestalOnBase from '@/assets/setup/openarm-pedestal-on-base.webp'
import openyamBaseArrow from '@/assets/setup/openyam-base-arrow.webp'
import openyamBimanual from '@/assets/setup/openyam-bimanual.webp'
import openyamInBox from '@/assets/setup/openyam-in-box.webp'
import openyamOnExtrusion from '@/assets/setup/openyam-on-extrusion.webp'

/** A photo of a step, from the setup guides on docs.anvil.bot: `alt` says what it shows. */
export interface MechPhoto {
  src: string
  alt: string
}

/** One step of putting a robot together. */
export interface MechStep {
  title: string
  body: string
  parts?: string[]
  warn?: string
  photo?: MechPhoto
}

/** A robot the guide has assembly steps for, by its keys in `api/workcell`: every version that goes together the same. */
export interface MechRobot {
  robots: string[]
  label: string
  steps: MechStep[]
  manual: { id: string; label: string; detail: string }[]
}

const unbox = (photo: MechPhoto): MechStep => ({
  title: 'Unbox',
  body: 'Lay everything out and check it against your order. Exact contents vary by order.',
  photo,
})

const camera: MechStep = {
  title: 'Mount the camera',
  body: 'The camera module ships with two M3x6 screws attached. Fasten it to the camera mount, plug in the attached screw-lock cable and tighten.',
  parts: ['2× M3x6'],
  warn: 'Don’t over-tighten the camera screws. It can damage the camera.',
  photo: { src: cameraOnMount, alt: 'Camera module on its mount' },
}

const can = (leaderPorts: string): MechStep => ({
  title: 'Plug the robot into the Devbox',
  body:
    'Plug each arm’s CAN cable into its orange Robot CAN interface: the left arm into the left follower one, the right ' +
    `arm into the right. ${leaderPorts}`,
  warn: 'Plug in the CAN cables before you turn on the Devbox. Plugging in while it’s on can disable the CAN interfaces until you reboot.',
  photo: { src: devboxCanPorts, alt: 'Devbox rear, follower and leader CAN interfaces' },
})

const power: MechStep = {
  title: 'Connect power',
  body: 'Plug the keyboard’s USB adapter into any free USB port. Plug both Devbox power cables into the wall. The robot and computer power separately: the red switch on the back turns on the robot, the switch on the front turns on the computer.',
  photo: { src: devboxRear, alt: 'Devbox rear, Devbox power and robot power with its red switch' },
}

const clamp = {
  id: 'clamp',
  label: 'Base clamped down',
  detail: 'C-clamps on the base plate. Arms can tip while moving.',
}
const clearance = {
  id: 'clearance',
  label: 'Room to move',
  detail: 'Nothing within the arms’ reach, people included.',
}
const powerSwitch = {
  id: 'switch',
  label: 'Power switch in reach',
  detail: 'The red switch cuts every motor. Keep it where you can hit it.',
}
const LEADERS = 'Leader arms go into the leader CAN interfaces; leave those empty for Quest teleop.'

export const MECH_ROBOTS: MechRobot[] = [
  {
    robots: ['openarm-2-2'],
    label: 'OpenARM 2.0',
    steps: [
      unbox({ src: openarmInBox, alt: 'OpenARM arms in the box' }),
      {
        title: 'Attach the pedestal to the base',
        body: 'Secure the base plate to a flat surface, then bolt the pedestal onto it.',
        parts: ['8× M6x12'],
        warn: 'The OpenARM can topple. Clamp the base plate with several C-clamps, whether it’s on a table or the Wheeled Lift Base.',
        photo: { src: openarmPedestalOnBase, alt: 'Pedestal bolted to base plate' },
      },
      {
        title: 'Attach the grippers',
        body: 'Fasten a gripper to each wrist attachment point.',
        parts: ['3× M3x6 per wrist'],
        photo: { src: openarmGripperScrews, alt: 'Gripper screws at the wrist' },
      },
      {
        title: 'Plug in the grippers',
        body: 'Plug each gripper’s motor cable into the last motor on its arm.',
        photo: { src: openarmGripperCable, alt: 'Gripper cable plugged into the last motor' },
      },
      camera,
      can(LEADERS),
      power,
    ],
    manual: [clamp, clearance, powerSwitch],
  },
  {
    robots: ['openyam-1-1', 'openyam-2-1'],
    label: 'OpenYAM',
    steps: [
      unbox({ src: openyamInBox, alt: 'OpenYAM in the box' }),
      camera,
      {
        title: 'Orient the robot',
        body:
          'Stand behind the robot, facing your workspace, and find the arrow engraved on the base plate. With the base ' +
          'plate along the table’s edge, the arrow points to your left. With the base plate pointing into the table, the ' +
          'arrow points away from you, at the workspace.',
        photo: { src: openyamBaseArrow, alt: 'Arrow engraved on the base plate, near J1' },
      },
      {
        title: 'Clamp the base down',
        body: 'Fasten the base plate to a flat surface with several C-clamps so it stays put while the arm moves.',
        warn: 'An unclamped OpenYAM can tip when it moves.',
      },
      {
        ...can(LEADERS),
        body:
          'Plug the arm’s CAN cable into the left follower CAN interface, and a leader arm into the left leader one. ' +
          'Leave the leader CAN interface empty for Quest teleop.',
      },
      power,
    ],
    manual: [
      clamp,
      {
        id: 'orient',
        label: 'Arm facing the workspace',
        detail:
          'From behind the robot, the base plate’s arrow points left (plate along the table’s edge) or at the workspace ' +
          '(plate pointing into the table). Camera cable tightened.',
      },
      clearance,
    ],
  },
  {
    robots: ['openyam-1-2', 'openyam-2-2'],
    label: 'OpenYAM bimanual',
    steps: [
      unbox({ src: openyamInBox, alt: 'OpenYAM in the box' }),
      {
        title: 'Lay out the bracket',
        body: 'The bimanual bracket ships as two pieces: the rectangular aluminum frame that holds the arms, and the camera bar.',
        photo: { src: bracketPieces, alt: 'Bracket: frame and camera bar' },
      },
      {
        title: 'Mount both arms on the frame',
        body:
          'Lay each OpenYAM base plate along the frame, parallel to it, grippers facing the lower bar (the side without ' +
          'the L connectors). Standing behind the frame, the arrow engraved on each base plate points to your left: ' +
          'both arms the same way, not mirrored. Line up the two holes on each side of the base plate with the slots in ' +
          'the frame and bolt into the pre-installed T-slot nuts. Slide both arms to the outer edges, next to the ' +
          'handles, before tightening.',
        parts: ['M6x10 screws', 'M6 T-slot nuts (installed)'],
        photo: { src: openyamOnExtrusion, alt: 'OpenYAM base plate on the extrusion, M6x10 screws' },
      },
      {
        title: 'Add the camera bar and camera',
        body: 'Slide the camera bar over the L connectors on the frame and tighten the set screws. Fasten the camera module to the mount at the top of the bar with its two M3x6 screws, then plug in and tighten the screw-lock cable.',
        parts: ['2× M3x6'],
        warn: 'Don’t over-tighten the camera screws. It can damage the camera.',
        photo: { src: cameraBarSetScrews, alt: 'Camera bar on the L connectors, set screws' },
      },
      {
        title: 'Orient and clamp the assembly',
        body:
          'Turn the assembly so the grippers face your workspace: from behind it, the arrows on both base plates point ' +
          'to your left, along the frame. Then clamp the whole assembly to your table or Wheeled Lift Base with several ' +
          'C-clamps.',
        warn: 'This is critical. The arms can tip the assembly when they move.',
        photo: { src: openyamBimanual, alt: 'Two OpenYAMs on the bracket' },
      },
      can(LEADERS),
      power,
    ],
    manual: [
      clamp,
      {
        id: 'orient',
        label: 'Arms on the frame',
        detail:
          'Base plates along the frame, both arrows pointing left as seen from behind the robot. Camera cable tightened.',
      },
      clearance,
    ],
  },
]

/** The steps for the robot keyed `robot`, if the guide has them. */
export function mechOf(robot: string | null | undefined): MechRobot | undefined {
  return MECH_ROBOTS.find((mech) => robot != null && mech.robots.includes(robot))
}

/** How an OpenYAM's base plate goes on the table in each mount, by the `id` of `OPENYAM_MOUNTS`. */
export const MOUNT_STEPS: Record<'parallel' | 'perpendicular', { title: string; body: string }> = {
  parallel: {
    title: 'Base plate along the table edge',
    body:
      'Lay the base plate along the table edge, its long side against the edge, with the arm reaching out over ' +
      'the table: from behind the robot, the arrow on the base plate points to your left. Clamp both ends.',
  },
  perpendicular: {
    title: 'Base plate pointing into the table',
    body:
      'Set the base plate with its short side against the table edge and its long side pointing into the table, with the arm reaching ' +
      'out along it: the arrow on the base plate points at the workspace. Clamp it at both ends.',
  },
}
