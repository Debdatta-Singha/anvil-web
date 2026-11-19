import type { Schemas } from '@/api/client'
import type { WorkcellWire } from '@/api/workcell'
import { armLabel } from '@/pages/robot-info/data'

type Finding = Schemas['Finding']

/** One motor of an arm: its joint as the description names it, e.g. `joint_4`, its motor, e.g. `J4`, and whether it
 * is the gripper's. */
interface ArmMotor {
  joint: string
  motor: string
  gripper: boolean
}

/** One arm as its readiness check heard it: the port it was asked on, or why it was placed on none, its motors in chain
 * order, and the joints of those that did not answer. */
export interface ArmLife {
  arm: string
  link: string | null
  unplaced: string | null
  motors: ArmMotor[]
  silent: string[]
}

/** Each arm of `wire` by its findings in `findings`: a joint is silent where its own finding is `missing`, and every
 * one is where the arm's bus answered nothing and no joint was asked. */
export function armsAlive(wire: WorkcellWire, findings: Finding[]): ArmLife[] {
  return wire.robot.arms.map((arm) => {
    const description = arm.description as {
      joints: { name: string; motor: string }[]
      gripper?: { joint?: { name: string; motor: string } }
    }
    const motors = [
      ...description.joints.map((joint) => ({ joint: joint.name, motor: joint.motor, gripper: false })),
      ...(description.gripper?.joint
        ? [{ joint: description.gripper.joint.name, motor: description.gripper.joint.motor, gripper: true }]
        : []),
    ]
    const mine = findings.filter((finding) => finding.arm === arm.name)
    const asked = mine.some((finding) => finding.joint !== null)
    // An arm on no port has one finding, about no port, saying why.
    const unplaced =
      mine.find((finding) => finding.joint === null && finding.interface === null && finding.severity === 'missing')
        ?.detail ?? null
    const busSilent = mine.some((finding) => finding.joint === null && finding.severity === 'missing')
    const silent = asked
      ? motors
          .filter(({ joint }) => mine.some((finding) => finding.joint === joint && finding.severity === 'missing'))
          .map(({ joint }) => joint)
      : busSilent
        ? motors.map(({ joint }) => joint)
        : []
    const link = mine.find((finding) => finding.interface !== null)?.interface ?? null
    return { arm: arm.name, link, unplaced, motors, silent }
  })
}

/** What an arm's check says to someone: how many motors answered, or which did not and the cable to check. */
export function lifeLine(wire: WorkcellWire, life: ArmLife): string {
  const label = armLabel(wire, life.arm)
  const total = life.motors.length
  if (life.unplaced !== null) return `${label} is not on a CAN interface: ${life.unplaced}.`
  if (life.silent.length === 0) return `${label} · ${life.link} · ${total} of ${total} motors`
  if (life.silent.length === total) {
    return `${label}: no motors answered on ${life.link}. Check its CAN cable and that it is powered.`
  }
  const silent = life.motors.filter(({ joint }) => life.silent.includes(joint))
  if (silent.every((motor) => motor.gripper)) return `${label}: its gripper did not answer. Check the gripper's cable.`
  const first = life.motors.findIndex(({ joint }) => life.silent.includes(joint))
  const before = life.motors[first - 1]
  const cable = before ? `the cable from ${before.motor} to ${silent[0]?.motor}` : `the cable into ${silent[0]?.motor}`
  const named = silent.map(({ motor }) => motor).join(', ')
  return `${label}: ${named} did not answer. Check ${cable}.`
}

/** An arm's check in a few words, beside its port: whether all is well, and if not, what is missing. */
export function lifeStatus(life: ArmLife): { ok: boolean; text: string } {
  const total = life.motors.length
  if (life.unplaced !== null) return { ok: false, text: 'Not on an interface' }
  if (life.silent.length === 0) return { ok: true, text: `${total} of ${total} motors` }
  if (life.silent.length === total) return { ok: false, text: 'No motors answering' }
  const silent = life.motors.filter(({ joint }) => life.silent.includes(joint))
  if (silent.every((motor) => motor.gripper)) return { ok: false, text: 'No gripper' }
  return { ok: false, text: `${silent.map(({ motor }) => motor).join(', ')} not answering` }
}
