import type { Schemas } from '@/api/client'
import type { ArmWire, WorkcellWire } from '@/api/workcell'

type HardwareReport = Schemas['HardwareReport']
export type PlacedBy = Schemas['DetectedArm']['placed_by']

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

/**
 * Each arm of the preset `name`, `wire`, on a link: as the survey placed it where it detected this preset, else on the
 * link its declared bus names. `edits` are someone's choices over that, by arm.
 */
export function armLinks(
  name: string,
  wire: WorkcellWire,
  hardware: HardwareReport,
  edits: Record<string, string>
): ArmLink[] {
  const detected = hardware.presets?.find((preset) => preset.name === name)
  return wire.robot.arms.map((arm) => {
    const placed = detected?.arms.find((found) => found.arm === arm.name)
    const link = placed?.interface ?? linkFor(arm.bus, hardware)
    const placedBy = placed?.placed_by ?? (link === null ? null : 'link_name')
    const edit = edits[arm.name]
    // A guess someone kept is no longer a guess.
    if (edit === undefined || (edit === link && placedBy !== 'guess')) {
      return { arm: arm.name, link, placedBy }
    }
    return { arm: arm.name, link: edit, placedBy: null }
  })
}

/** `edits` with `arm` put on `link`, and whichever arm was on it moved to where `arm` was. */
export function assign(links: ArmLink[], edits: Record<string, string>, arm: string, link: string) {
  const next = { ...edits, [arm]: link }
  const from = links.find((found) => found.arm === arm)?.link
  const other = links.find((found) => found.arm !== arm && found.link === link)
  if (other && from) next[other.arm] = from
  return next
}

/**
 * The edits that put the saved workcell, the preset `name`, back where it was saved: an arm someone set on a port by
 * hand, or one saved off where the survey places it. Records and an only port place an arm anyway.
 */
export function savedEdits(name: string, saved: WorkcellWire, hardware: HardwareReport): Record<string, string> {
  const detected = hardware.presets?.find((preset) => preset.name === name)
  const edits: Record<string, string> = {}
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
 * The preset's arms as saving them states them. An arm someone put on a port is set there by hand, which outranks what
 * its drives are flashed as. An arm placed by its records keeps its declared bus, since the records place it anyway; any
 * other keeps its declared bus where that names its link on this host, and names the link where it does not.
 */
export function placedArms(wire: WorkcellWire, links: ArmLink[], hardware: HardwareReport): ArmWire[] {
  return wire.robot.arms.map((arm) => {
    const placed = links.find((found) => found.arm === arm.name)
    if (placed?.link && placed.placedBy === null) return { ...arm, bus: placed.link, bus_overridden: true }
    if (!placed?.link || placed.placedBy === 'records') return arm
    const bus = linkFor(arm.bus, hardware) === placed.link ? arm.bus : placed.link
    return { ...arm, bus }
  })
}

/**
 * Whether someone has to say which arm is on which port, as the survey placed `links` on its own: an arm it put on no
 * port, or only guessed or went by the port's name for, as for two arms built alike or flashed alike.
 */
export function needsAssigning(links: ArmLink[]): boolean {
  return links.some((link) => link.link === null || link.placedBy === 'guess' || link.placedBy === 'link_name')
}

/** The arms of the saved workcell someone set on a port by hand that this host has: said already. */
export function setByHand(saved: WorkcellWire, hardware: HardwareReport): string[] {
  return saved.robot.arms
    .filter((arm) => arm.bus_overridden === true && linkFor(arm.bus, hardware) !== null)
    .map((arm) => arm.name)
}

/** The arms said to be where they are once `arm` is said to be on its link in `next`: it, and no arm moved to make room. */
export function confirmAssigned(confirmed: string[], links: ArmLink[], next: ArmLink[], arm: string): string[] {
  const moved = (name: string) =>
    links.find((link) => link.arm === name)?.link !== next.find((link) => link.arm === name)?.link
  return [...confirmed.filter((name) => name !== arm && !moved(name)), arm]
}
