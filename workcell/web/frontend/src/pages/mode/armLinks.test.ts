import { describe, expect, it } from 'vitest'

import type { Schemas } from '@/api/client'
import type { ArmWire, WorkcellWire } from '@/api/workcell'

import { armLinks, assignAndInfer, placedArms, savedEdits } from './armLinks'

type PlacedBy = Schemas['DetectedArm']['placed_by']

function arm(name: string, bus: string): ArmWire {
  return {
    name,
    bus,
    role: 'follower',
    side: name === 'left' ? 'left' : 'right',
    bus_overridden: false,
    description: { family: 'openarm', version: 2, joints: [] },
  }
}

function link(name: string, namedFor: string | null): Schemas['SurveyedInterface'] {
  return {
    interface: name,
    named_for: namedFor,
    error: null,
    can_state: null,
    bit_rate_bps: null,
    rx_errors: 0,
    tx_errors: 0,
    motors: [],
    identified: null,
  }
}

const WIRE: WorkcellWire = { robot: { arms: [arm('left', 'follower_l'), arm('right', 'follower_r')] }, cameras: [] }

function hardware(placedBy: PlacedBy): Schemas['HardwareReport'] {
  return {
    source: 'probe',
    interfaces: [link('can0', 'follower_l'), link('can1', 'follower_r')],
    presets: [
      {
        name: 'BIMANUAL',
        records_ignored: false,
        arms: [
          { arm: 'left', interface: 'can0', placed_by: placedBy },
          { arm: 'right', interface: 'can1', placed_by: placedBy },
        ],
      },
    ],
  }
}

describe('armLinks', () => {
  it('moves an arm the port names placed, naming the link its declared bus does not', () => {
    const found = hardware('link_name')
    const links = armLinks('BIMANUAL', WIRE, found, { left: 'can1', right: 'can0' })
    expect(placedArms(WIRE, links, found).map((placed) => placed.bus)).toEqual(['can1', 'can0'])
    // Unmoved, each keeps the bus it is declared on.
    const unmoved = armLinks('BIMANUAL', WIRE, found, {})
    expect(placedArms(WIRE, unmoved, found).map((placed) => placed.bus)).toEqual(['follower_l', 'follower_r'])
  })

  it('saves arms someone put on ports as set by hand, and reads them back the same', () => {
    const found = hardware('guess')
    // Left as guessed, the guess shown is saved as set by hand too, so what runs is what was shown.
    for (const edits of [{}, { left: 'can1', right: 'can0' }] as Record<string, string>[]) {
      const links = armLinks('BIMANUAL', WIRE, found, edits)
      const saved = { ...WIRE, robot: { arms: placedArms(WIRE, links, found) } }
      expect(saved.robot.arms.map((placed) => placed.bus_overridden)).toEqual([true, true])
      const reread = armLinks('BIMANUAL', WIRE, found, savedEdits('BIMANUAL', saved, found))
      expect(reread.map((placed) => placed.link)).toEqual(links.map((placed) => placed.link))
      expect(placedArms(WIRE, reread, found)).toEqual(saved.robot.arms)
    }
  })
})

describe('assignAndInfer', () => {
  it('puts the last arm on the last port once every other is said', () => {
    const quad: WorkcellWire = {
      robot: { arms: ['a', 'b', 'c'].map((name, index) => arm(name, `can${index}`)) },
      cameras: [],
    }
    const found = { ...hardware('guess'), interfaces: ['can0', 'can1', 'can2'].map((name) => link(name, null)) }
    const links = armLinks('BIMANUAL', quad, found, {})
    const ports = ['can0', 'can1', 'can2']
    // One of three said: two left, nothing to infer.
    expect(assignAndInfer(links, {}, [], ports, 'a', 'can2')).toEqual({ a: 'can2', c: 'can0' })
    // Two of three said: the third is on the port left.
    const edits = { a: 'can2', c: 'can0' }
    const twoSaid = assignAndInfer(armLinks('BIMANUAL', quad, found, edits), edits, ['a'], ports, 'b', 'can0')
    expect(twoSaid).toEqual({ a: 'can2', b: 'can0', c: 'can1' })
  })
})
