import { describe, expect, it } from 'vitest'
import { URDFJoint, URDFLink, URDFRobot } from 'urdf-loader/src/URDFClasses.js'

import { framedLinks, NO_FRAMES } from './frames'

describe('the frames drawn', () => {
  it('stand each unit on the link its mount hangs off the root, and each arm on its first joint’s link', () => {
    // world -> mount -> torso -> fixed -> arm base -> first joint -> link 1, as an OpenArm unit hangs each arm.
    const robot = new URDFRobot()
    const [mount, torso, fixed, armBase, firstJoint, link1] = [
      new URDFJoint(),
      new URDFLink(),
      new URDFJoint(),
      new URDFLink(),
      new URDFJoint(),
      new URDFLink(),
    ]
    robot.add(mount.add(torso.add(fixed.add(armBase.add(firstJoint.add(link1))))))

    const framed = framedLinks(robot, [firstJoint], { ...NO_FRAMES, world: true, units: true, arms: true })

    expect([...framed]).toEqual([
      [robot, 'world'],
      [torso, 'units'],
      [armBase, 'arms'],
    ])
  })
})
