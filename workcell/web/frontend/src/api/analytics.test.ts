import { afterEach, describe, expect, it, vi } from 'vitest'

import { track } from './analytics'
import { call, client } from './client'

vi.mock('./client', () => ({ call: vi.fn(), client: { POST: vi.fn() } }))

const MINUTE_MS = 60_000

function sessionSent(index: number): number | undefined {
  // The client's overloads type the mocked call's arguments as `never`, so they are named here.
  const sent = vi.mocked(client.POST).mock.calls.at(index) as unknown as [string, { body: { session_id: number } }]
  return sent[1].body.session_id
}

describe('track', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
  })

  it('keeps one session until 30 minutes pass without an event, then starts the next at the event', () => {
    vi.mocked(call).mockResolvedValue(undefined)
    vi.useFakeTimers({ now: 1_700_000_000_000 })

    track('Page Viewed')
    vi.advanceTimersByTime(29 * MINUTE_MS)
    track('Page Viewed')
    vi.advanceTimersByTime(30 * MINUTE_MS)
    track('Page Viewed')

    expect(sessionSent(0)).toBe(1_700_000_000_000)
    expect(sessionSent(1)).toBe(1_700_000_000_000)
    expect(sessionSent(2)).toBe(1_700_000_000_000 + 59 * MINUTE_MS)
  })
})
