import { useCallback } from 'react'

import { call, client } from '@/api/client'
import { ErrorNote } from '@/components/ErrorNote'
import { Card, CardLabel } from '@/components/ui/Card'
import { Switch } from '@/components/ui/Switch'
import { useAction } from '@/lib/useAction'

import { useLoaded } from '../robot-info/data'

const loadPreferences = () => call(client.GET('/api/v1/preferences'))
const loadViewer = () => call(client.GET('/api/v1/viewer'))

/**
 * Whether the cameras' images are for the box's own screen alone, or for anyone who can open the page; changed only on
 * the box itself, else a page it hides the cameras from could show them again.
 */
export function CameraPrivacy() {
  const preferences = useLoaded(loadPreferences)
  const viewer = useLoaded(loadViewer)
  const action = useAction()
  const boxOnly = preferences.value?.cameras_on_box_only ?? false
  const onTheBox = viewer.value?.on_the_box ?? false
  const { reload } = preferences
  const set = useCallback(
    (next: boolean) =>
      action.run('privacy', async () => {
        await call(client.PATCH('/api/v1/preferences', { body: { cameras_on_box_only: next } }))
        reload()
      }),
    [action, reload]
  )

  return (
    <div className="flex flex-col gap-4">
      <Card className="gap-3">
        <div className="flex items-start justify-between gap-6">
          <div className="flex flex-col gap-1">
            <CardLabel>Show cameras only on this box</CardLabel>
            <span className="text-[17px] font-semibold">
              {boxOnly
                ? 'On: only the screen plugged into this box shows the cameras'
                : 'Off: anyone who can open this page sees the cameras'}
            </span>
            <p className="max-w-150 text-sm leading-5 text-muted">
              On, a page opened anywhere else, from a laptop on your network or by Anvil over remote support, shows no
              live camera and no camera frame in Inspect. Recordings still hold their video, so a downloaded episode
              shows it. Only the box&rsquo;s own screen, at localhost, changes this.
            </p>
            {viewer.value !== undefined && !onTheBox && (
              <p className="max-w-150 text-sm leading-5 font-medium">
                This page is not on the box&rsquo;s own screen, so it can&rsquo;t change this.
              </p>
            )}
          </div>
          <Switch
            checked={boxOnly}
            disabled={preferences.value === undefined || !onTheBox || action.pending !== null}
            onCheckedChange={(next) => void set(next)}
            aria-label="Show cameras only on this box"
          />
        </div>
      </Card>
      <ErrorNote error={preferences.error ?? viewer.error ?? action.error} />
    </div>
  )
}
