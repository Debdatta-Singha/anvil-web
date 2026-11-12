import { describe, expect, it } from 'vitest'

import type { Schemas } from '@/api/client'
import type { ArmWire, WorkcellWire } from '@/api/workcell'

import { armLinks, assign, confirmAssigned, placedArms, savedEdits } from './armLinks'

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
    // Left as guessed, nobody said anything: the arms keep their buses, and the guess is asked again.
    for (const [edits, byHand] of [
      [{}, false],
      [{ left: 'can1', right: 'can0' }, true],
    ] as [Record<string, string>, boolean][]) {
      const links = armLinks('BIMANUAL', WIRE, found, edits)
      const saved = { ...WIRE, robot: { arms: placedArms(WIRE, links, found) } }
      expect(saved.robot.arms.map((placed) => placed.bus_overridden)).toEqual([byHand, byHand])
      const reread = armLinks('BIMANUAL', WIRE, found, savedEdits('BIMANUAL', saved, found))
      expect(reread.map((placed) => placed.link)).toEqual(links.map((placed) => placed.link))
      expect(placedArms(WIRE, reread, found)).toEqual(saved.robot.arms)
    }
  })
})

describe('confirmAssigned', () => {
  it('unsays the arm an assignment moved to make room', () => {
    const found = hardware('guess')
    const links = armLinks('BIMANUAL', WIRE, found, {})
    const next = armLinks('BIMANUAL', WIRE, found, assign(links, {}, 'left', 'can1'))
    expect(confirmAssigned(['left', 'right'], links, next, 'left')).toEqual(['left'])
    expect(confirmAssigned(['right'], links, links, 'left')).toEqual(['right', 'left'])
  })
})
