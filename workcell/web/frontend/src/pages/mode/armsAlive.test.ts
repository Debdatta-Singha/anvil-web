import { describe, expect, it } from 'vitest'

import type { Schemas } from '@/api/client'
import type { ArmWire, WorkcellWire } from '@/api/workcell'

import { armsAlive, lifeLine } from './armsAlive'

// As much of an arm as the life line reads.
const LEFT = {
  name: 'left',
  bus: 'follower_l',
  role: 'follower',
  side: 'left',
  description: {
    family: 'openyam',
    version: 2,
    joints: [1, 2, 3, 4, 5, 6].map((n) => ({ name: `joint_${n}`, motor: `J${n}` })),
    gripper: { joint: { name: 'gripper', motor: 'J8' } },
  },
} as unknown as ArmWire
const WIRE = { robot: { arms: [LEFT] }, cameras: [] } as unknown as WorkcellWire

function finding(severity: string, joint: string | null): Schemas['Finding'] {
  const holds_up = severity === 'fail'
  return { severity, holds_up, subject: 'left', detail: '', arm: 'left', joint, interface: 'can0', camera: null }
}

describe('armsAlive', () => {
  it('names the motors that did not answer and the cable before the first of them', () => {
    const findings = [
      finding('pass', null),
      ...LEFT.description.joints.map((_, i) => finding(i === 3 || i === 4 ? 'missing' : 'pass', `joint_${i + 1}`)),
      finding('pass', 'gripper'),
    ]
    const [life] = armsAlive(WIRE, findings)
    expect(life && lifeLine(WIRE, life)).toBe('Left arm: J4, J5 did not answer. Check the cable from J3 to J4.')
  })

  it('takes a bus that answered nothing, and asked no joint, as every motor silent', () => {
    const [life] = armsAlive(WIRE, [finding('fail', null)])
    expect(life?.silent).toHaveLength(7)
    expect(life && lifeLine(WIRE, life)).toMatch(/^Left arm: no motors answered on can0/)
  })

  it('says why an arm is on no port, in the check’s words, and never names the bus it declares', () => {
    const why = 'can1 is flashed as a follower; if that is this arm, set its port by hand'
    const [life] = armsAlive(WIRE, [{ ...finding('fail', null), interface: null, detail: why }])
    expect(life?.silent).toHaveLength(7)
    expect(life && lifeLine(WIRE, life)).toBe(`Left arm is not on a CAN interface: ${why}.`)
  })
})
