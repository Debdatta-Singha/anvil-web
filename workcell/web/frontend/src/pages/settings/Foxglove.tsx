import { Download } from 'lucide-react'
import { useCallback, useEffect } from 'react'

import { call, client } from '@/api/client'
import { useRobot } from '@/api/robot'
import { CopyLine } from '@/components/CopyLine'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Card, CardLabel } from '@/components/ui/Card'
import { Switch } from '@/components/ui/Switch'
import { useAction } from '@/lib/useAction'

import { useLoaded } from '../robot-info/data'

const loadPreferences = () => call(client.GET('/api/v1/preferences'))
const loadLive = () => call(client.GET('/api/v1/live'))

/** Whether the robot is served live to Foxglove while it is up, and where to connect to it while it is. */
export function Foxglove() {
  const preferences = useLoaded(loadPreferences)
  const live = useLoaded(loadLive)
  const action = useAction()
  const phase = useRobot()?.phase
  const on = preferences.value?.foxglove_live ?? false
  const port = live.value?.port ?? null
  const { reload: reloadPreferences } = preferences
  const { reload: reloadLive } = live
  // The live view starts as the robot comes up and stops as it goes down.
  useEffect(reloadLive, [phase, reloadLive])
  const set = useCallback(
    (next: boolean) =>
      action.run('foxglove', async () => {
        await call(client.PATCH('/api/v1/preferences', { body: { foxglove_live: next } }))
        reloadPreferences()
        reloadLive()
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
              {!on ? 'Off' : port !== null ? 'On: serving the robot to Foxglove' : 'On: serves once the robot is up'}
            </span>
            <p className="max-w-150 text-sm leading-5 text-muted">
              While the robot is up, Foxglove shows it live: the arms in 3D, every camera and a plot of every joint, the
              same channels a recording holds. Anyone who can open this page can connect, and nothing is encrypted, so
              leave it off on a network you don&rsquo;t trust. It costs a few percent of a core, and each camera about a
              megabyte a second for every viewer watching it.
            </p>
          </div>
          <Switch
            checked={on}
            disabled={preferences.value === undefined || action.pending !== null}
            onCheckedChange={(next) => void set(next)}
            aria-label="Live view in Foxglove"
          />
        </div>
        {on && port !== null && (
          <div className="flex max-w-150 flex-col gap-2">
            <p className="text-sm leading-5">
              In the Foxglove desktop app, open a connection, choose Foxglove WebSocket, and give this address. Import
              the layout once, with Layouts, Import from file, to draw the robot and its cameras.
            </p>
            <CopyLine text={`ws://${window.location.hostname}:${port}`} label="the Foxglove address" />
            <div>
              <Button asChild variant="quiet" size="sm">
                <a href="/api/v1/live/layout" download>
                  <Download className="size-4" />
                  Download layout
                </a>
              </Button>
            </div>
          </div>
        )}
      </Card>
      <ErrorNote error={preferences.error ?? live.error ?? action.error ?? live.value?.error ?? null} />
    </div>
  )
}
