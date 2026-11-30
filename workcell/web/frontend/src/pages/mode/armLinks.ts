import type { Schemas } from '@/api/client'
import { drivenGripperOf, type ArmWire, type WorkcellWire } from '@/api/workcell'

type HardwareReport = Schemas['HardwareReport']
/** What put an arm on its link. An interface's name is no more than a `guess` to whoever cabled the arms, so it is one
 * here, for someone to confirm. */
export type PlacedBy = Exclude<Schemas['DetectedArm']['placed_by'], 'link_name'>

/** Where one arm of a preset is on this host, and what put it there: `null` for someone. */
export interface ArmLink {
  arm: string
  link: string | null
  placedBy: PlacedBy | null
}

/** The link a declared bus names on this host: the link by that name, or the one whose name stands for it. */
function linkFor(bus: string, hardware: HardwareReport): string | null {
  const links = hardware.interfaces ?? []
  return (
    (links.find((link) => link.interface === bus) ?? links.find((link) => link.named_for === bus))?.interface ?? null
  )
}

/** Someone's choices of link, by arm: `null` for an arm taken off its link by another put there. */
export type Edits = Record<string, string | null>

/**
 * Each arm of the preset `name`, `wire`, on a link: as the survey placed it where it detected this preset, else on the
 * link its declared bus names. `edits` are someone's choices over that, by arm.
 */
export function armLinks(name: string, wire: WorkcellWire, hardware: HardwareReport, edits: Edits): ArmLink[] {
  const detected = hardware.presets?.find((preset) => preset.name === name)
  return wire.robot.arms.map((arm) => {
    const placed = detected?.arms.find((found) => found.arm === arm.name)
    const link = placed?.interface ?? linkFor(arm.bus, hardware)
    const stated = placed?.placed_by ?? (link === null ? null : 'guess')
    const placedBy = stated === 'link_name' ? 'guess' : stated
    const edit = edits[arm.name]
    // A guess someone kept is no longer a guess.
    if (edit === undefined || (edit === link && placedBy !== 'guess')) {
      return { arm: arm.name, link, placedBy }
    }
    return { arm: arm.name, link: edit, placedBy: null }
  })
}

/** `edits` with `arm` put on `link`, and whichever arm was on it moved to where `arm` was, off any link where `arm`
 * was on none. */
export function assign(links: ArmLink[], edits: Edits, arm: string, link: string): Edits {
  const next = { ...edits, [arm]: link }
  const from = links.find((found) => found.arm === arm)?.link ?? null
  const other = links.find((found) => found.arm !== arm && found.link === link)
  if (other) next[other.arm] = from
  return next
}

/** `edits` with every arm the survey only guessed kept where it is, as someone's choice. */
export function confirmGuesses(links: ArmLink[], edits: Edits): Edits {
  const next = { ...edits }
  for (const found of links) if (found.placedBy === 'guess') next[found.arm] = found.link
  return next
}

/**
 * The edits that put the saved workcell, the preset `name`, back where it was saved: an arm someone set on a port by
 * hand, or one saved off where the survey places it. Records and an only port place an arm anyway.
 */
export function savedEdits(name: string, saved: WorkcellWire, hardware: HardwareReport): Edits {
  const detected = hardware.presets?.find((preset) => preset.name === name)
  const edits: Edits = {}
  for (const arm of saved.robot.arms) {
    const link = linkFor(arm.bus, hardware)
    const placed = detected?.arms.find((found) => found.arm === arm.name)
    const certain = placed?.placed_by === 'records' || placed?.placed_by === 'only'
    // A port set by hand outranks the records, as it does when the robot comes up.
    const kept = arm.bus_overridden === true || (!certain && placed?.interface !== link)
    if (link !== null && kept) edits[arm.name] = link
  }
  return edits
}

/** The interface `arm` is on: the one the robot drives it on while up, else the one its declared bus names. */
export function portOf(arm: ArmWire, hardware: HardwareReport | undefined): string | null {
  if (hardware === undefined) return null
  return hardware.links?.find((link) => link.arm === arm.name)?.interface ?? linkFor(arm.bus, hardware)
}

/**
 * The preset's arms as saving them states them, as the matching shows them. An arm someone put on a port, or one the
 * survey only guessed, is set there by hand, which outranks what its drives are flashed as, so what was shown is what
 * runs. An arm placed by its records keeps its declared bus, since the records place it anyway; any other keeps its
 * declared bus where that names its link on this host, and names the link where it does not.
 */
export function placedArms(wire: WorkcellWire, links: ArmLink[], hardware: HardwareReport): ArmWire[] {
  return wire.robot.arms.map((arm) => {
    const placed = links.find((found) => found.arm === arm.name)
    if (placed?.link && (placed.placedBy === null || placed.placedBy === 'guess')) {
      return { ...arm, bus: placed.link, bus_overridden: true }
    }
    if (!placed?.link || placed.placedBy === 'records') return arm
    const bus = linkFor(arm.bus, hardware) === placed.link ? arm.bus : placed.link
    return { ...arm, bus }
  })
}

/**
 * `edits` with `arm` put on `link`, as `assign` does, and then, where only one arm and one port with motors are left
 * that nobody has said, that arm on that port: told one of a pair, the other is the other.
 */
export function assignAndInfer(
  links: ArmLink[],
  edits: Edits,
  said: string[],
  ports: string[],
  arm: string,
  link: string
): Edits {
  const next = assign(links, edits, arm, link)
  const saidNow = [...said.filter((name) => name !== arm), arm]
  const portOf = (name: string) => (name in next ? next[name] : links.find((found) => found.arm === name)?.link)
  const saidPorts = saidNow.map(portOf)
  const arms = links.map((found) => found.arm).filter((name) => !saidNow.includes(name))
  const left = ports.filter((port) => !saidPorts.includes(port))
  if (arms.length !== 1 || left.length !== 1) return next
  return assign(
    links.map((found) => ({ ...found, link: found.arm in next ? next[found.arm]! : found.link })),
    next,
    arms[0]!,
    left[0]!
  )
}

/**
 * How many motors of the arm a surveyed interface's motors make did not answer, counted against `arm`, the workcell's
 * arm on that interface, where there is one: a motor the workcell's arm does not have, the gripper's under an external
 * gripper, is not one it is short of.
 */
export function missingMotors(port: Schemas['SurveyedInterface'], arm: ArmWire | undefined): number {
  const missing = port.identified?.candidates[0]?.missing ?? []
  if (arm === undefined) return missing.length
  const own = [...arm.description.joints.map((joint) => joint.motor), drivenGripperOf(arm)?.joint.motor]
  return missing.filter((motor) => own.includes(motor)).length
}
