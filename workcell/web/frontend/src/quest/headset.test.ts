import { describe, expect, it } from 'vitest'

import { stagesOf } from './headset'

describe('stagesOf', () => {
  it('groups the checks by stage in order, a failure outranking checks not run yet and those a warning', () => {
    const stages = stagesOf([
      { name: 'USB', stage: 'Connected', outcome: 'passed', message: '' },
      { name: 'ADB', stage: 'Connected', outcome: 'failed', message: 'accept the prompt' },
      { name: 'Awake', stage: 'Running', outcome: 'untested', message: '' },
      { name: 'Headset battery', stage: 'Batteries', outcome: 'warned', message: 'headset 12%: charge it' },
      { name: 'Controller batteries', stage: 'Batteries', outcome: 'passed', message: '' },
    ])
    expect(stages.map((stage) => [stage.name, stage.state])).toEqual([
      ['Connected', 'warn'],
      ['Running', 'waiting'],
      ['Batteries', 'warn'],
    ])
  })
})
