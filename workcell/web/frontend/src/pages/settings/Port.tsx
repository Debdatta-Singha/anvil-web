import { useState } from 'react'

import { call, client, type Schemas } from '@/api/client'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Card, CardLabel } from '@/components/ui/Card'
import { useAction } from '@/lib/useAction'

// How long the restarted web app gets to answer on its port before the page stops waiting for it.
const RESTART_TIMEOUT_MS = 60_000
const POLL_MS = 1000

/**
 * The web app's port, where it runs as a service: saved, and the web app restarted onto it, the page following it
 * there. A port changed off the box moves this page too, since it is the same address on another port.
 */
export function Port({ status }: { status: Schemas['WebPort'] }) {
  const action = useAction()
  const [entered, setEntered] = useState<string | null>(null)
  if (!status.restartable) return null
  const wanted = entered ?? String(status.port)
  const valid = /^\d+$/.test(wanted) && Number(wanted) >= 1024 && Number(wanted) <= 65535

  const restart = () =>
    action.run('port', async () => {
      const next = Number(wanted)
      await call(client.PUT('/api/v1/system/port', { body: { port: next } }))
      await followTo(next)
    })

  return (
    <Card className="gap-3">
      <div className="flex items-start justify-between gap-6">
        <div className="flex flex-col gap-1">
          <CardLabel>Port</CardLabel>
          <span className="text-[17px] font-semibold">Serving on port {status.port}</span>
          <p className="max-w-150 text-sm leading-5 text-muted">
            Where this web app listens, kept for every start after. Restarting moves it there, so the robot has to be
            down and nothing recording; this page follows it to the new port.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <input
            type="text"
            inputMode="numeric"
            aria-label="Port"
            value={wanted}
            onChange={(event) => setEntered(event.target.value)}
            className="w-24 rounded-sm border border-line-strong bg-card px-3 py-2.5 text-base outline-none focus:border-ink"
          />
          <Button
            variant="primary"
            size="md"
            disabled={!valid || action.pending !== null}
            onClick={() => void restart()}
          >
            {action.pending === 'port' ? 'Restarting…' : 'Restart on this port'}
          </Button>
        </div>
      </div>
      <ErrorNote error={action.error} />
    </Card>
  )
}

/** Waits until the web app answers on `port` of this host, then opens this page there. */
async function followTo(port: number) {
  const origin = `${window.location.protocol}//${window.location.hostname}:${port}`
  // Long enough for a restart on this same port to have stopped answering, so the answer awaited is the new one's.
  await sleep(2 * POLL_MS)
  const deadline = Date.now() + RESTART_TIMEOUT_MS
  while (Date.now() < deadline) {
    try {
      // Another port is another origin, whose answer a page cannot read; that one comes at all is enough.
      await fetch(`${origin}/api/v1/system`, { mode: 'no-cors', cache: 'no-store' })
      window.location.href = `${origin}${window.location.pathname}${window.location.search}`
      return
    } catch {
      await sleep(POLL_MS)
    }
  }
  throw new Error(`the web app did not answer on port ${port} within a minute; journalctl --unit anvil-web says why`)
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
