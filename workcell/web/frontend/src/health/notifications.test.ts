import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Problem } from './categories'
import { CLEAR_HOLD_MS, clearNotice, sync, useNotices, type Notice } from './notifications'

// The store outside React: `useSyncExternalStore`'s snapshot is the module's own list.
vi.mock('react', () => ({ useSyncExternalStore: (_: unknown, snapshot: () => Notice[]) => snapshot() }))

const cameraOut: Problem = { key: 'test:cameras:wrist', tone: 'warn', text: 'wrist: no video', surface: 'notice' }
const motorFault: Problem = { key: 'test:motors:7', tone: 'bad', text: 'Left J8: No reply', surface: 'banner' }
const useNotice = (key: string) => useNotices().find((one) => one.key === key)

describe('the notices', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('keep a camera the backend retries as one notice, cleared only once it has stayed gone', () => {
    sync([{ category: 'cameras', problem: cameraOut }])
    sync([])
    vi.advanceTimersByTime(CLEAR_HOLD_MS / 2)
    sync([{ category: 'cameras', problem: cameraOut }])
    expect([useNotice(cameraOut.key)?.count, useNotice(cameraOut.key)?.clearedAt]).toEqual([1, null])
    sync([])
    vi.advanceTimersByTime(CLEAR_HOLD_MS)
    expect(useNotice(cameraOut.key)?.clearedAt).not.toBeNull()
  })

  it('pop a notice up, and keep what a banner already says as history, neither popped up nor counted unread', () => {
    sync([
      { category: 'cameras', problem: cameraOut },
      { category: 'motors', problem: motorFault },
    ])
    const [camera, motor] = [useNotice(cameraOut.key), useNotice(motorFault.key)]
    expect([camera?.toasting, camera?.read]).toEqual([true, false])
    expect([motor?.toasting, motor?.read]).toEqual([false, true])
  })

  it('leave one the operator cleared cleared while it lasts, and raise it again once it came back', () => {
    sync([{ category: 'cameras', problem: cameraOut }])
    clearNotice(cameraOut.key)
    sync([{ category: 'cameras', problem: cameraOut }])
    expect(useNotice(cameraOut.key)).toBeUndefined()
    sync([])
    sync([{ category: 'cameras', problem: cameraOut }])
    expect(useNotice(cameraOut.key)?.toasting).toBe(true)
  })
})
