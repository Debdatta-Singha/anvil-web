import { useCallback } from 'react'

import { call, client } from '@/api/client'
import { ErrorNote } from '@/components/ErrorNote'
import { SetUp } from '@/components/SetUp'
import { Card, CardLabel } from '@/components/ui/Card'
import { Switch } from '@/components/ui/Switch'
import { useAction } from '@/lib/useAction'

import { useLoaded } from '../robot-info/data'

const loadPreferences = () => call(client.GET('/api/v1/preferences'))

/** Whether every finished episode is compressed while the robot is idle, or only one someone presses Compress on. */
export function Compression() {
  const preferences = useLoaded(loadPreferences)
  const action = useAction()
  const auto = preferences.value?.auto_compress ?? false
  const { reload } = preferences
  const set = useCallback(
    (next: boolean) =>
      action.run('auto', async () => {
        await call(client.PATCH('/api/v1/preferences', { body: { auto_compress: next } }))
        reload()
      }),
    [action, reload]
  )

  return (
    <div className="flex flex-col gap-4">
      <Card className="gap-3">
        <div className="flex items-start justify-between gap-6">
          <div className="flex flex-col gap-1">
            <CardLabel>Auto-compress</CardLabel>
            <span className="text-[17px] font-semibold">
              {auto
                ? 'On: every finished episode is compressed by itself'
                : 'Off: an episode is compressed only when you press Compress on it'}
            </span>
            <p className="max-w-150 text-sm leading-5 text-muted">
              Compressing saves an episode&rsquo;s camera frames as H.264 video, a small part of their size. It is for
              good: the picture loses a little detail, and the original frames are not kept. On, each finished episode
              is compressed while the robot is idle, oldest first. Off, nothing is compressed until you press Compress
              on an episode, under Data or Inspect.
            </p>
            <div className="mt-1">
              <SetUp what="ffmpeg" />
            </div>
          </div>
          <Switch
            checked={auto}
            disabled={preferences.value === undefined || action.pending !== null}
            onCheckedChange={(next) => void set(next)}
            aria-label="Auto-compress"
          />
        </div>
      </Card>
      <ErrorNote error={preferences.error ?? action.error} />
    </div>
  )
}
