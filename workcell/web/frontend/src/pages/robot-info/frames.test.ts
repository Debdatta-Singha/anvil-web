import { describe, expect, it } from 'vitest'

import { framedNames, NO_FRAMES, type LinkTree } from './frames'

// world -> torso -> arm base -(first joint)-> link 1 -> tcp, as an OpenArm unit hangs each arm.
const TREE: LinkTree = {
  root: 'world',
  parentOf: new Map([
    ['world', null],
    ['torso', 'world'],
    ['arm_base', 'torso'],
    ['link_1', 'arm_base'],
    ['tcp', 'link_1'],
  ]),
  jointParent: new Map([
    ['mount', 'world'],
    ['fixed', 'torso'],
    ['joint_1', 'arm_base'],
    ['tool', 'link_1'],
  ]),
}
const framed = (shown: Partial<typeof NO_FRAMES>) => [
  ...framedNames(TREE, ['joint_1'], ['tcp'], { ...NO_FRAMES, ...shown }),
]

describe('the frames drawn', () => {
  it('stand each unit on the link it hangs off the root by, and each arm on its first joint’s link', () => {
    expect(framed({ world: true, units: true, arms: true })).toEqual([
      ['world', 'world'],
      ['torso', 'units'],
      ['arm_base', 'arms'],
    ])
  })

  it('find a preset’s frames on the robot shown, and draw only the links a custom pick names', () => {
    expect(framed({ preset: 'main', world: true, units: true })).toEqual([
      ['world', 'world'],
      ['tcp', 'tools'],
    ])
    expect(framed({ preset: 'hands' })).toEqual([['tcp', 'tools']])
    expect(framed({ preset: 'custom', custom: ['link_1', 'world', 'gone'] })).toEqual([
      ['link_1', 'picked'],
      ['world', 'world'],
    ])
  })
})
