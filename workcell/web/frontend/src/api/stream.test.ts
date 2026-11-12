import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { CameraStream, parseFrame } from './cameras'
import { Stream, subscription } from './stream'

class FakeSocket {
  static opened: FakeSocket[] = []
  readyState: number = WebSocket.CONNECTING
  binaryType = 'blob'
  sent: unknown[] = []
  onopen: (() => void) | null = null
  onmessage: ((message: { data: string | ArrayBuffer }) => void) | null = null
  onclose: (() => void) | null = null

  constructor(readonly url: string) {
    FakeSocket.opened.push(this)
  }

  send(text: string) {
    this.sent.push(JSON.parse(text))
  }

  close() {
    this.readyState = WebSocket.CLOSED
    this.onclose?.()
  }

  accept() {
    this.readyState = WebSocket.OPEN
    this.onopen?.()
  }

  drop() {
    this.readyState = WebSocket.CLOSED
    this.onclose?.()
  }
}

const makeFake = (url: string) => new FakeSocket(url) as unknown as WebSocket

beforeEach(() => {
  FakeSocket.opened = []
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('subscription', () => {
  it('asks each topic at the fastest rate anyone wants it', () => {
    const wants = [
      { topic: 'state' as const, rateHz: 10 },
      { topic: 'state' as const, rateHz: 30 },
      { topic: 'robot' as const, rateHz: 5 },
    ]
    expect(subscription(wants, true)).toEqual({ state: 30, robot: 5, events: true })
  })

  it('is nothing when nothing is wanted', () => {
    expect(subscription([], false)).toBeNull()
  })
})

describe('Stream', () => {
  it('subscribes on open, and again after the backend restarts', () => {
    const stream = new Stream(() => 'ws://box/api/v1/stream', makeFake)
    stream.subscribe('robot', 5, () => {})
    const first = FakeSocket.opened[0]!
    first.accept()
    expect(first.sent).toEqual([{ subscribe: { robot: 5, events: false } }])
    expect(stream.connected).toBe(true)

    first.drop()
    expect(stream.connected).toBe(false)
    vi.advanceTimersByTime(500)
    const second = FakeSocket.opened[1]!
    second.accept()
    expect(second.sent).toEqual([{ subscribe: { robot: 5, events: false } }])
  })

  it('hands each topic to its listeners and keeps the latest', () => {
    const stream = new Stream(() => 'ws://box', makeFake)
    const heard: number[] = []
    stream.subscribe('robot', 5, () => heard.push(1))
    FakeSocket.opened[0]!.accept()
    const message = { topic: 'robot', t_ns: 7, data: { phase: 'up' } }
    FakeSocket.opened[0]!.onmessage?.({ data: JSON.stringify(message) })
    expect(heard).toEqual([1])
    expect(stream.latestOf('robot')).toEqual({ data: { phase: 'up' }, t_ns: 7 })
  })

  it('tells each listener at its own rate, the last message after its period, and all at once on a flush', () => {
    const stream = new Stream(() => 'ws://box', makeFake)
    const slow = vi.fn()
    const fast = vi.fn()
    stream.subscribe('state', 2, slow)
    stream.subscribe('state', 30, fast)
    const socket = FakeSocket.opened[0]!
    socket.accept()
    const send = (q: number) => socket.onmessage?.({ data: JSON.stringify({ topic: 'state', t_ns: q, data: { q } }) })
    for (let q = 0; q < 10; q++) {
      send(q)
      vi.advanceTimersByTime(34)
    }
    expect(fast).toHaveBeenCalledTimes(10)
    expect(slow).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(500)
    expect(slow).toHaveBeenCalledTimes(2)
    expect(stream.latestOf('state')?.t_ns).toBe(9)

    send(10)
    void stream.flush()
    socket.onmessage?.({ data: JSON.stringify({ topic: 'flushed', t_ns: null, data: 1 }) })
    expect(slow).toHaveBeenCalledTimes(3)
  })

  it('closes once nothing wants it and does not come back', () => {
    const stream = new Stream(() => 'ws://box', makeFake)
    const unsubscribe = stream.subscribe('state', 30, () => {})
    FakeSocket.opened[0]!.accept()
    unsubscribe()
    vi.advanceTimersByTime(10_000)
    expect(FakeSocket.opened).toHaveLength(1)
    expect(stream.connected).toBe(false)
  })

  it('keeps the socket when it is wanted again at once', () => {
    const stream = new Stream(() => 'ws://box', makeFake)
    stream.subscribe('state', 30, () => {})()
    stream.subscribe('state', 30, () => {})
    FakeSocket.opened[0]!.accept()
    vi.advanceTimersByTime(10_000)
    expect(FakeSocket.opened).toHaveLength(1)
    expect(stream.connected).toBe(true)
  })
})

function frameMessage(header: object, jpeg: number[]): ArrayBuffer {
  const headerBytes = new TextEncoder().encode(JSON.stringify(header))
  const buffer = new ArrayBuffer(4 + headerBytes.length + jpeg.length)
  new DataView(buffer).setUint32(0, headerBytes.length, false)
  new Uint8Array(buffer, 4).set(headerBytes)
  new Uint8Array(buffer, 4 + headerBytes.length).set(jpeg)
  return buffer
}

describe('cameras', () => {
  const header = { camera: 'chest_cam', t_ns: 1, sequence: 2, width_px: 640, height_px: 480 }

  it('splits a frame into its header and its JPEG', () => {
    const frame = parseFrame(frameMessage(header, [0xff, 0xd8, 0xff]))
    expect(frame.header).toEqual(header)
    expect([...frame.jpeg]).toEqual([0xff, 0xd8, 0xff])
  })

  it('asks a camera that could not be sent again', () => {
    const cameras = new CameraStream(() => 'ws://box', makeFake)
    const errors: string[] = []
    cameras.subscribe('chest_cam', 15, { frame: () => {}, error: (error) => errors.push(error) })
    const socket = FakeSocket.opened[0]!
    socket.accept()
    socket.onmessage?.({ data: JSON.stringify({ camera: 'chest_cam', error: 'no chest_cam is open' }) })
    expect(errors).toEqual(['no chest_cam is open'])
    vi.advanceTimersByTime(2000)
    expect(socket.sent).toEqual([{ subscribe: { chest_cam: 15 } }, { subscribe: { chest_cam: 15 } }])
  })
})

describe('Stream.flush', () => {
  it('resolves on its own flushed, and at once when the socket goes', async () => {
    const stream = new Stream(() => 'ws://box', makeFake)
    stream.subscribe('robot', 5, () => {})
    const socket = FakeSocket.opened[0]!
    socket.accept()
    const answered = vi.fn()
    void stream.flush().then(answered)
    expect(socket.sent.at(-1)).toEqual({ flush: 1 })
    socket.onmessage?.({ data: JSON.stringify({ topic: 'flushed', t_ns: null, data: 1 }) })
    await Promise.resolve()
    expect(answered).toHaveBeenCalled()

    const dropped = vi.fn()
    void stream.flush().then(dropped)
    socket.drop()
    await Promise.resolve()
    expect(dropped).toHaveBeenCalled()
  })
})
