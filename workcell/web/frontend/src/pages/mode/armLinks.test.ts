import { describe, expect, it } from 'vitest'

import type { Schemas } from '@/api/client'
import type { ArmWire, WorkcellWire } from '@/api/workcell'

import { armLinks, assign, assignAndInfer, confirmGuesses, missingMotors, placedArms, savedEdits } from './armLinks'

type PlacedBy = Schemas['DetectedArm']['placed_by']

// As much of an arm as the links read.
function arm(name: string, bus: string): ArmWire {
  return {
    name,
    bus,
    role: 'follower',
    side: name === 'left' ? 'left' : 'right',
    bus_overridden: false,
    description: { family: 'openarm', version: 2, joints: [] },
  } as unknown as ArmWire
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

const WIRE = {
  robot: { arms: [arm('left', 'follower_l'), arm('right', 'follower_r')] },
  cameras: [],
} as unknown as WorkcellWire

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
  it("reads an arm its port's name placed as a guess, for someone to confirm", () => {
    const links = armLinks('BIMANUAL', WIRE, hardware('link_name'), {})
    expect(links.map((placed) => placed.placedBy)).toEqual(['guess', 'guess'])
  })

  it('moves an arm placed for certain, naming the link its declared bus does not', () => {
    const found = hardware('only')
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
      const saved = { ...WIRE, robot: { ...WIRE.robot, arms: placedArms(WIRE, links, found) } }
      expect(saved.robot.arms.map((placed) => placed.bus_overridden)).toEqual([true, true])
      const reread = armLinks('BIMANUAL', WIRE, found, savedEdits('BIMANUAL', saved, found))
      expect(reread.map((placed) => placed.link)).toEqual(links.map((placed) => placed.link))
      expect(placedArms(WIRE, reread, found)).toEqual(saved.robot.arms)
    }
  })
})

describe('assign', () => {
  it('takes the arm that was on a port off it where the arm put there came from none', () => {
    // No link stands for either arm's bus, so nothing detected places neither.
    const found = { ...hardware('guess'), interfaces: [link('can0', null)], presets: [] }
    const first = assign(armLinks('BIMANUAL', WIRE, found, {}), {}, 'left', 'can0')
    const links = armLinks(
      'BIMANUAL',
      WIRE,
      found,
      assign(armLinks('BIMANUAL', WIRE, found, first), first, 'right', 'can0')
    )
    expect(links.map((placed) => placed.link)).toEqual([null, 'can0'])
  })
})

describe('confirmGuesses', () => {
  it("keeps each guessed arm where it is as someone's choice, a guess no longer", () => {
    const found = hardware('guess')
    const links = armLinks('BIMANUAL', WIRE, found, confirmGuesses(armLinks('BIMANUAL', WIRE, found, {}), {}))
    expect(links).toEqual([
      { arm: 'left', link: 'can0', placedBy: null },
      { arm: 'right', link: 'can1', placedBy: null },
    ])
  })
})

describe('assignAndInfer', () => {
  it('puts the last arm on the last port once every other is said', () => {
    const quad = {
      robot: { arms: ['a', 'b', 'c'].map((name, index) => arm(name, `can${index}`)) },
      cameras: [],
    } as unknown as WorkcellWire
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

describe('the motors an interface is short of', () => {
  it('counts only motors the workcell’s arm on it has, so not a gripper that is external', () => {
    const port = {
      identified: { candidates: [{ variant: 'openyam/v2', family: 'openyam', missing: ['J3', 'J7'] }] },
    } as unknown as Schemas['SurveyedInterface']
    const joints = [{ motor: 'J1' }, { motor: 'J3' }]
    const driven = { description: { joints, gripper: { joint: { motor: 'J7' } } } } as unknown as ArmWire
    const external = { description: { joints, gripper: { external: {} } } } as unknown as ArmWire
    expect([missingMotors(port, driven), missingMotors(port, external), missingMotors(port, undefined)]).toEqual([
      2, 1, 2,
    ])
  })
})
