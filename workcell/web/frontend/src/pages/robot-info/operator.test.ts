import { describe, expect, it } from 'vitest'

import type { QuestOperator } from '@/api/teleop'

import { wornHead } from './operator'

const LEVEL = [0, 0, 0, 1]

function operator(headY: number, tracked = true): QuestOperator {
  const hand = (x: number) => ({ pose: { position: [x, 1.1, -0.4], orientation: LEVEL }, tracked: true })
  return {
    head: { pose: { position: [0, headY, 0], orientation: LEVEL }, tracked },
    left: hand(-0.2),
    right: hand(0.2),
  }
}

describe('the operator figure', () => {
  it('is drawn only for a headset someone is wearing or has round their neck', () => {
    expect(wornHead(operator(1.65)), 'worn').not.toBeNull()
    expect(wornHead(operator(1.3)), 'round a neck').not.toBeNull()
    expect(wornHead(operator(0.78)), 'on a table').toBeNull()
    expect(wornHead(operator(1.65, false)), 'lost').toBeNull()
    expect(wornHead({ ...operator(1.65), head: null }), 'a streamer older than 1.3.0 sends no head').toBeNull()
  })
})
