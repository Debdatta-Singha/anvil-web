import { describe, expect, it } from 'vitest'

import { bindingOf, boundOf, controlGroups, firstArgument, summaryOf } from './questActions'

const ACTIONS = [
  'toggle_recording',
  'record_stop',
  'mark_success',
  'set_motion_frame',
  'toggle_axis_lock',
  'axis_lock_on',
  'jump',
]
const named = { profiles: [], presets: [], followers: 2 }

describe('the Quest button picker', () => {
  const groups = controlGroups(ACTIONS)

  it('reads each binding as its control, the way it is worked and what it carries', () => {
    expect(summaryOf('toggle_recording:success', groups, named)).toEqual({
      title: 'Recording',
      detail: 'start / stop · as success',
    })
    // Two ways share an action and differ by the argument each always carries.
    expect(boundOf('set_motion_frame:world', groups)?.way.label).toBe('World')
    // An older app's binding names the lock after the arms.
    expect(summaryOf('axis_lock_on:both:gripper:z', groups, named).detail).toBe('on · both arms')
    expect(summaryOf(null, groups, named).title).toBe('Nothing')
  })

  it('offers only what the SDK does, an action it does not know under its own name, and never marking an episode', () => {
    const titles = groups.flatMap((group) => group.controls.map((control) => control.title))
    expect(titles).toEqual(['Recording', 'Motion frame', 'Axis lock', 'jump'])
    expect(boundOf('toggle_recording', groups)?.control.ways.map((way) => way.verb)).toEqual([
      'toggle_recording',
      'record_stop',
    ])
    expect(summaryOf('jump', groups, named)).toEqual({ title: 'jump', detail: '' })
  })

  it('keeps what a binding carried when its control is worked another way', () => {
    const bound = boundOf('toggle_axis_lock:both', groups)!
    const on = bound.control.ways.find((way) => way.verb === 'axis_lock_on')!
    const argument = firstArgument(on, 'right_a', named, { asks: bound.way.asks, argument: bound.argument })
    expect(bindingOf(on, argument ?? null)).toBe('axis_lock_on:both')
    expect(bindingOf(on, firstArgument(on, 'right_a', named) ?? null)).toBe('axis_lock_on:right')
  })
})
