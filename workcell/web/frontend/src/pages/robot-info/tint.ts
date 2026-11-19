import type { Schemas } from '@/api/client'
import type { UrdfJoint } from '@/api/motors'
import type { StateData } from '@/api/stream'

/** What the 3D view tints each link by. */
export type Tint = Schemas['Tint']

export const TINT_LABELS: Record<Tint, string> = {
  off: 'Off',
  torque: 'Torque',
  temperature: 'Temperature',
  limits: 'Joint limits',
}

/** The tints offered: every one but temperature in the sim, which reports none, unless it is the one chosen. */
export function tintsOffered(sim: boolean, chosen: Tint): Tint[] {
  return (Object.keys(TINT_LABELS) as Tint[]).filter((tint) => tint !== 'temperature' || !sim || tint === chosen)
}

// The temperature a motor starts out at, °C: a link turns toward red from here to its drive's cutoff.
const ROOM_C = 25
// Within this share of its travel from either end, a joint turns toward red, all the way at the end.
const LIMIT_RAMP_SHARE = 0.15

/** Each actuator's torque full scale and travel, by the URDF joints that follow it. */
export interface ActuatorLimits {
  tauMaxNm: Map<number, number>
  travelRad: Map<number, [number, number]>
}

/** Each actuator's limits off `joints`, `GET /workcell/urdf/joints`. */
export function actuatorLimitsOf(joints: UrdfJoint[]): ActuatorLimits {
  const limits: ActuatorLimits = { tauMaxNm: new Map(), travelRad: new Map() }
  for (const joint of joints) {
    if (joint.actuator === null) continue
    if (joint.tau_max_nm) limits.tauMaxNm.set(joint.actuator, joint.tau_max_nm)
    const [lowerRad, upperRad] = joint.travel_rad ?? []
    if (lowerRad !== undefined && upperRad !== undefined) limits.travelRad.set(joint.actuator, [lowerRad, upperRad])
  }
  return limits
}

const unit = (share: number) => Math.min(1, Math.max(0, share))

/**
 * How near each actuator stands to the limit `tint` measures, 0 to 1, by actuator: its torque against its full scale,
 * its windings' temperature against its drive's cutoff, or its position against the nearer end of its travel. An
 * actuator whose limit is not known is left out; `null` for `off`.
 */
export function sharesOf(tint: Tint, state: StateData, limits: ActuatorLimits): Map<number, number> | null {
  if (tint === 'off') return null
  const shares = new Map<number, number>()
  if (tint === 'torque') {
    for (const [actuator, tauMaxNm] of limits.tauMaxNm) {
      const tauNm = state.tau[actuator]
      if (tauNm !== undefined) shares.set(actuator, unit(Math.abs(tauNm) / tauMaxNm))
    }
  } else if (tint === 'temperature') {
    state.temp_rotor_cutoff_c.forEach((cutoffC, actuator) => {
      const tempC = state.temp_rotor_c[actuator]
      if (cutoffC !== null && tempC !== undefined && cutoffC > ROOM_C)
        shares.set(actuator, unit((tempC - ROOM_C) / (cutoffC - ROOM_C)))
    })
  } else {
    for (const [actuator, [lowerRad, upperRad]] of limits.travelRad) {
      const qRad = state.q[actuator]
      const rampRad = (upperRad - lowerRad) * LIMIT_RAMP_SHARE
      if (qRad !== undefined && rampRad > 0)
        shares.set(actuator, unit(1 - Math.min(qRad - lowerRad, upperRad - qRad) / rampRad))
    }
  }
  return shares
}
