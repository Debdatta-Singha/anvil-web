import { EyeOff } from 'lucide-react'
import { useCallback } from 'react'

import { call, client } from '@/api/client'
import { useEvents, type StreamEvent } from '@/api/stream'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/Dialog'
import { Switch } from '@/components/ui/Switch'
import { useAction } from '@/lib/useAction'

import { useLoaded } from '../robot-info/data'

const loadPreferences = () => call(client.GET('/api/v1/preferences'))
const loadViewer = () => call(client.GET('/api/v1/viewer'))

/**
 * A quiet button saying whether the cameras' images are for the box's own screen alone, or for anyone who can open the
 * page, opening the switch; changed only on the box itself, else a page it hides the cameras from could show them again.
 */
export function CameraPrivacy() {
  const preferences = useLoaded(loadPreferences)
  const viewer = useLoaded(loadViewer)
  const action = useAction()
  const boxOnly = preferences.value?.cameras_on_box_only ?? false
  const onTheBox = viewer.value?.on_the_box ?? false
  const { reload } = preferences
  // Changed from another page or the box, the preference read here is read again.
  useEvents(
    useCallback(
      (event: StreamEvent) => {
        if (event.kind === 'settings') reload()
      },
      [reload]
    )
  )
  const set = useCallback(
    (next: boolean) =>
      action.run('privacy', async () => {
        await call(client.PATCH('/api/v1/preferences', { body: { cameras_on_box_only: next } }))
        reload()
      }),
    [action, reload]
  )

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm" className="self-start text-muted">
          <EyeOff className="size-4" />
          Privacy: {boxOnly ? 'cameras on the robot’s computer only' : 'cameras on every page'}
        </Button>
      </DialogTrigger>
      <DialogContent title="Show cameras only on the robot’s computer" className="max-w-130">
        <div className="flex items-start justify-between gap-6">
          <div className="flex flex-col gap-2">
            <span className="text-[17px] font-semibold">
              {boxOnly
                ? 'On: only the screen plugged into the robot’s computer shows the cameras'
                : 'Off: anyone who can open this page sees the cameras'}
            </span>
            <p className="text-sm leading-5 text-muted">
              On, other computers see no camera images; recordings still hold their video. Only the screen plugged into
              the robot&rsquo;s computer can change it.
            </p>
            {viewer.value !== undefined && !onTheBox && (
              <p className="text-sm leading-5 font-medium">
                This page is not on the screen plugged into the robot&rsquo;s computer, so it can&rsquo;t change this.
              </p>
            )}
          </div>
          <Switch
            checked={boxOnly}
            disabled={preferences.value === undefined || !onTheBox || action.pending !== null}
            onCheckedChange={(next) => void set(next)}
            aria-label="Show cameras only on the robot’s computer"
          />
        </div>
        <ErrorNote error={preferences.error ?? viewer.error ?? action.error} />
      </DialogContent>
    </Dialog>
  )
}
