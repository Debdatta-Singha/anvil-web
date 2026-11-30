import { describe, expect, it } from 'vitest'

import { framesOf } from './errors'

describe('framesOf', () => {
  it('reads the frames of a V8 stack and of a Firefox one, outermost first, passing over what is not a frame', () => {
    const v8 = [
      "TypeError: Cannot read properties of undefined (reading 'q')",
      '    at Tile (http://box/assets/index-a1b2.js:12:345)',
      '    at http://box/assets/index-a1b2.js:40:7',
      '    at async Promise.all (index 0)',
    ].join('\n')
    const firefox = ['Tile@http://box/assets/index-a1b2.js:12:345', '@http://box/assets/index-a1b2.js:40:7', ''].join(
      '\n'
    )
    const expected = [
      { function: '?', file: 'http://box/assets/index-a1b2.js', line: 40 },
      { function: 'Tile', file: 'http://box/assets/index-a1b2.js', line: 12 },
    ]
    expect(framesOf(v8)).toEqual(expected)
    expect(framesOf(firefox)).toEqual(expected)
  })
})
