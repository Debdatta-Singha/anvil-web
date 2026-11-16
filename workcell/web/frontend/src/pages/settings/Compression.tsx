import { useCallback } from 'react'

import { call, client } from '@/api/client'
import { ErrorNote } from '@/components/ErrorNote'
import { SetUp } from '@/components/SetUp'
import { Card, CardLabel } from '@/components/ui/Card'
import { Switch } from '@/components/ui/Switch'
import { useAction } from '@/lib/useAction'

import { useLoaded } from '../robot-info/data'

const loadPreferences = () => call(client.GET('/api/v1/preferences'))

/** Whether every finished episode is compressed while the robot is idle, or only one asked for from Inspect. */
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
                ? 'On: every episode is compressed while the robot is idle'
                : 'Off: compress episodes one at a time'}
            </span>
            <p className="max-w-150 text-sm leading-5 text-muted">
              Compression re-encodes an episode&rsquo;s cameras as H.264 video, a fraction of their size, and replaces
              the recording on the machine. It is lossy: the original frames are gone for good. It runs only while the
              robot is idle and pauses when you record, drive or home it.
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
