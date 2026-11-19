import { describe, expect, it } from 'vitest'

import { driverStatusOf, episodeOfPath, nextEpisode, parseBinding } from './teleop'

const episode = (session: string, index: number) => ({
  session,
  index,
  size_bytes: 1,
  modified_at: '',
  recorded_at: null,
  duration_s: null,
  can_good_pct: null,
  frames_good_pct: null,
  compressed: false,
  compressing: false,
  finished: true,
  queued: false,
  message_count: null,
  topic_count: null,
  cameras: [],
  outcome: null,
  note: null,
  annotations: [],
  relabeled: false,
})

describe('episodes', () => {
  it('reads the episode a recording is from its path', () => {
    expect(episodeOfPath('/home/op/anvil-episodes/cup-stacking/0007.mcap')).toBe(7)
    expect(episodeOfPath(null)).toBeNull()
  })

  it('numbers the next episode after the highest, not the count, as the recorder does', () => {
    const onDisk = [episode('a', 1), episode('a', 4), episode('b', 9)]
    expect(nextEpisode(onDisk, 'a')).toBe(5)
    expect(nextEpisode(onDisk, 'new')).toBe(1)
  })
})

describe('the Quest', () => {
  it('splits a binding into its action and the argument the action carries', () => {
    expect(parseBinding('switch_profile:3')).toEqual({ verb: 'switch_profile', argument: '3' })
    expect(parseBinding('rehome')).toEqual({ verb: 'rehome', argument: null })
  })

  it('tells the drivers apart by what their status reports', () => {
    expect(driverStatusOf({ followers: [] })?.kind).toBe('leader_follower')
    expect(driverStatusOf({ headset: [], arms: [] })?.kind).toBe('quest')
    expect(driverStatusOf({ session: 'picks', index: 1, duration_s: 4 })?.kind).toBe('episode_replay')
    expect(driverStatusOf(null)).toBeNull()
  })
})
