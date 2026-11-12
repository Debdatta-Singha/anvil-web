import { describe, expect, it } from 'vitest'

import type { StateData } from '@/api/stream'

import { sharesOf, type ActuatorLimits } from './tint'

const limits: ActuatorLimits = {
  tauMaxNm: new Map(),
  travelRad: new Map([
    [0, [-1, 1]],
    [1, [-1, 1]],
    [2, [-1, 1]],
  ]),
}

function state(fields: Partial<StateData>): StateData {
  return { q: [], tau: [], temp_rotor_c: [], temp_rotor_cutoff_c: [], ...fields } as unknown as StateData
}

describe('sharesOf', () => {
  it('turns a joint red only over the last of its travel, all the way at either end and past it', () => {
    const shares = sharesOf('limits', state({ q: [0, 0.85, -1.2] }), limits)
    expect(shares?.get(0)).toBe(0)
    expect(shares?.get(1)).toBeCloseTo(0.5)
    expect(shares?.get(2)).toBe(1)
  })

  it('leaves out a motor whose drive did not say its cutoff', () => {
    const shares = sharesOf('temperature', state({ temp_rotor_c: [60, 60], temp_rotor_cutoff_c: [95, null] }), limits)
    expect([...(shares ?? [])]).toEqual([[0, 0.5]])
  })
})
