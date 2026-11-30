import { Download } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { call, client } from '@/api/client'
import { useRobot } from '@/api/robot'
import { CopyLine } from '@/components/CopyLine'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Card, CardLabel } from '@/components/ui/Card'
import { InfoTip } from '@/components/ui/InfoTip'
import { Switch } from '@/components/ui/Switch'
import { useAction } from '@/lib/useAction'

import { useLoaded } from '../robot-info/data'

// The ports the live view may be moved to, as the backend holds them: one a user can bind.
const MIN_PORT = 1024
const MAX_PORT = 65535

const loadPreferences = () => call(client.GET('/api/v1/preferences'))
const loadLive = () => call(client.GET('/api/v1/live'))

/**
 * Whether the robot is served live to Foxglove while it is up, the address a viewer connects to, on or off, and the
 * port that address ends in, which moves the live view at once where it is serving.
 */
export function Foxglove() {
  const preferences = useLoaded(loadPreferences)
  const live = useLoaded(loadLive)
  const action = useAction()
  const phase = useRobot()?.phase
  const on = preferences.value?.foxglove_live ?? false
  const savedPort = preferences.value?.foxglove_live_port
  const serving = on && (live.value?.port ?? null) !== null
  const [entered, setEntered] = useState<string | null>(null)
  const wanted = entered ?? (savedPort === undefined ? '' : String(savedPort))
  const valid = /^\d+$/.test(wanted) && Number(wanted) >= MIN_PORT && Number(wanted) <= MAX_PORT
  const { reload: reloadPreferences } = preferences
  const { reload: reloadLive } = live
  // The live view starts as the robot comes up and stops as it goes down.
  useEffect(reloadLive, [phase, reloadLive])
  const change = useCallback(
    (name: string, body: { foxglove_live: boolean } | { foxglove_live_port: number }) =>
      action.run(name, async () => {
        try {
          await call(client.PATCH('/api/v1/preferences', { body }))
          setEntered(null)
        } finally {
          reloadPreferences()
          reloadLive()
        }
      }),
    [action, reloadPreferences, reloadLive]
  )

  return (
    <div className="flex flex-col gap-4">
      <Card className="gap-3">
        <div className="flex items-start justify-between gap-6">
          <div className="flex flex-col gap-1">
            <CardLabel>Live view in Foxglove</CardLabel>
            <span className="text-[17px] font-semibold">
              {!on
                ? 'Off'
                : serving
                  ? 'On: serving the robot to Foxglove'
                  : live.value?.error
                    ? 'On: did not start'
                    : 'On: serves once the robot is up'}
            </span>
            <p className="max-w-160 text-sm leading-5 text-muted">
              Shows the robot live in Foxglove while it is up: the arms in 3D, every camera and every joint.{' '}
              <InfoTip>
                Anyone who can open this page can connect, and nothing is encrypted, so leave it off on a network you
                don&rsquo;t trust. Each camera costs about a megabyte a second per viewer.
              </InfoTip>
            </p>
          </div>
          <Switch
            checked={on}
            disabled={preferences.value === undefined || action.pending !== null}
            onCheckedChange={(next) => void change('foxglove', { foxglove_live: next })}
            aria-label="Live view in Foxglove"
          />
        </div>
      </Card>
      <Card className="gap-3">
        <div className="flex flex-col gap-1">
          <CardLabel>Where Foxglove connects</CardLabel>
          <p className="max-w-160 text-sm leading-5 text-muted">
            This is the address Foxglove needs to show the robot: in Foxglove, open a connection, choose Foxglove
            WebSocket, and paste it.
            {!serving && ' Nothing answers there until the live view is on and the robot is up.'}
          </p>
        </div>
        <div className="max-w-150">
          <CopyLine
            text={`ws://${window.location.hostname}:${savedPort ?? '…'}`}
            label="the address Foxglove connects to"
          />
        </div>
        <div className="flex items-center justify-between gap-6">
          <div className="flex flex-col gap-1">
            <span className="text-[15px] font-semibold">Port</span>
            <p className="max-w-150 text-sm leading-5 text-muted">
              The number the address ends in. Change it when something else on the robot&rsquo;s computer already uses
              it, to any from {MIN_PORT} to {MAX_PORT}
              {serving ? '; the live view moves there at once, and a viewer connects again.' : '.'}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <input
              type="text"
              inputMode="numeric"
              aria-label="Port Foxglove connects to"
              value={wanted}
              onChange={(event) => setEntered(event.target.value)}
              className="w-24 rounded-sm border border-line-strong bg-card px-3 py-2.5 text-base outline-none focus:border-ink"
            />
            <Button
              variant="primary"
              size="md"
              disabled={!valid || Number(wanted) === savedPort || action.pending !== null}
              onClick={() => void change('port', { foxglove_live_port: Number(wanted) })}
            >
              Save
            </Button>
          </div>
        </div>
        <div className="flex items-center gap-3">
          {serving ? (
            <Button asChild variant="quiet" size="sm">
              <a href="/api/v1/live/layout" download>
                <Download className="size-4" />
                Download layout
              </a>
            </Button>
          ) : (
            <Button variant="quiet" size="sm" disabled>
              <Download className="size-4" />
              Download layout
            </Button>
          )}
          <span className="text-sm leading-5 text-muted">
            {serving
              ? 'Import it in Foxglove once to draw the robot and its cameras.'
              : 'Drawn from the robot being served, so it downloads once the live view is serving.'}
          </span>
        </div>
      </Card>
      <ErrorNote error={preferences.error ?? live.error ?? action.error ?? live.value?.error ?? null} />
    </div>
  )
}
