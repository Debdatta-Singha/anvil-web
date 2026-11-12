/** What a socket is built with; the browser's `WebSocket`, or a fake in the tests. */
export type SocketFactory = (url: string) => WebSocket

// A backend restarting takes a few seconds; retry soon, then settle at a slow poll.
const RETRY_FIRST_MS = 500
const RETRY_MAX_MS = 5000
// How long a socket nobody wants stays open: a page changing view, or React remounting, wants it again at once.
const IDLE_CLOSE_MS = 1000

/** Whether the page is out of sight, a tab in the background or a window minimized: nothing it draws is seen. */
export function pageHidden(): boolean {
  // No document in the tests, which run on Node.
  return typeof document !== 'undefined' && document.hidden
}

/** The URL of one of the backend's sockets, on the origin the page came from. */
export function socketUrl(path: string): string {
  const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws'
  return `${scheme}://${window.location.host}${path}`
}

/**
 * One socket to the backend that comes back on its own: opened while anything wants it, reopened after a close with
 * backoff, and given its subscription again on every open, since the backend forgets a socket's subscription with it.
 * It is asked again whenever the page is hidden or shown, so a subscription can leave out what nobody would see.
 */
export abstract class ReconnectingSocket {
  private socket: WebSocket | null = null
  private retryMs = RETRY_FIRST_MS
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  private idleTimer: ReturnType<typeof setTimeout> | null = null
  private readonly connectedListeners = new Set<() => void>()
  connected = false

  protected constructor(
    private readonly url: () => string,
    private readonly makeSocket: SocketFactory
  ) {
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => this.resubscribe())
  }

  /** The subscription to send, `null` while nothing is wanted and the socket can close. */
  protected abstract subscription(): object | null

  protected abstract receive(data: string | ArrayBuffer): void

  /** Sends the subscription as it now stands, opening the socket if it is wanted and closing it if not. */
  protected resubscribe(): void {
    const wanted = this.subscription()
    if (wanted === null) {
      this.idleTimer ??= setTimeout(() => {
        this.idleTimer = null
        if (this.subscription() === null) this.close()
      }, IDLE_CLOSE_MS)
      return
    }
    if (this.idleTimer !== null) {
      clearTimeout(this.idleTimer)
      this.idleTimer = null
    }
    if (this.socket === null) {
      this.open()
      return
    }
    if (this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify({ subscribe: wanted }))
    }
  }

  /** Sends `message` on the open socket; whether there was one to send it on. */
  protected send(message: object): boolean {
    if (this.socket?.readyState !== WebSocket.OPEN) return false
    this.socket.send(JSON.stringify(message))
    return true
  }

  onConnectedChange(listener: () => void): () => void {
    this.connectedListeners.add(listener)
    return () => this.connectedListeners.delete(listener)
  }

  private setConnected(connected: boolean): void {
    if (this.connected === connected) return
    this.connected = connected
    for (const listener of this.connectedListeners) listener()
  }

  private open(): void {
    const socket = this.makeSocket(this.url())
    socket.binaryType = 'arraybuffer'
    this.socket = socket
    socket.onopen = () => {
      this.retryMs = RETRY_FIRST_MS
      this.setConnected(true)
      this.resubscribe()
    }
    socket.onmessage = (message: MessageEvent<string | ArrayBuffer>) => this.receive(message.data)
    socket.onclose = () => {
      if (this.socket !== socket) return
      this.socket = null
      this.setConnected(false)
      if (this.subscription() === null) return
      this.retryTimer = setTimeout(() => {
        this.retryTimer = null
        if (this.socket === null) this.resubscribe()
      }, this.retryMs)
      this.retryMs = Math.min(this.retryMs * 2, RETRY_MAX_MS)
    }
  }

  /**
   * Gives up on a socket that is open but no longer answers, as a frozen backend's or one behind a dropped Wi-Fi link
   * is, which the browser may not notice for minutes: closed now, and opened again as after any close.
   */
  protected drop(): void {
    this.socket?.close()
    this.socket?.onclose?.(new CloseEvent('close'))
  }

  private close(): void {
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer)
      this.retryTimer = null
    }
    const socket = this.socket
    this.socket = null
    socket?.close()
    this.setConnected(false)
  }
}
