import { describe, expect, it } from 'vitest'

import { afterSaved, turnOf, waitingIn, type Outcome, type Sequence } from './zeroingSequence'

const ZEROED: Outcome = { joint: 'joint_1', outcome: { outcome: 'zeroed' } }
const BLOCKED: Outcome = { joint: 'joint_2', outcome: { outcome: 'blocked', reason: 'held 3° from its zero' } }

function sequence(way: Sequence['way']): Sequence {
  return { way, arms: ['left', 'right'], saved: [], started: true, stopped: null }
}

describe('afterSaved', () => {
  it('stops an automatic run, which nobody watches, at an arm with a joint left unzeroed, and carries a sweep on', () => {
    expect(turnOf(afterSaved(sequence('auto'), [ZEROED], null))).toBe('right')
    for (const outcomes of [[ZEROED, BLOCKED], []]) {
      const stopped = afterSaved(sequence('auto'), outcomes, null)
      expect(stopped.stopped?.arm).toBe('left')
      expect(turnOf(stopped)).toBeNull()
      expect(waitingIn(stopped)).toEqual(['right'])
    }
    expect(turnOf(afterSaved(sequence('sweep'), [ZEROED, BLOCKED], null))).toBe('right')
  })
})
