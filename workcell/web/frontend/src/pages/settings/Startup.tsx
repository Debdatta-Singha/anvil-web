import { useCallback } from 'react'

import { call, client } from '@/api/client'
import { ErrorNote } from '@/components/ErrorNote'
import { Card, CardLabel } from '@/components/ui/Card'
import { InfoTip } from '@/components/ui/InfoTip'
import { Switch } from '@/components/ui/Switch'
import { useAction } from '@/lib/useAction'

import { useLoaded } from '../robot-info/data'

const loadPreferences = () => call(client.GET('/api/v1/preferences'))

/** Whether Activate refuses a robot that is not all there, or brings up what answers. */
export function Startup() {
  const preferences = useLoaded(loadPreferences)
  const action = useAction()
  const strict = preferences.value?.strict_start ?? false
  const { reload } = preferences
  const set = useCallback(
    (next: boolean) =>
      action.run('strict', async () => {
        await call(client.PATCH('/api/v1/preferences', { body: { strict_start: next } }))
        reload()
      }),
    [action, reload]
  )

  return (
    <div className="flex flex-col gap-4">
      <Card className="gap-3">
        <div className="flex items-start justify-between gap-6">
          <div className="flex flex-col gap-1">
            <CardLabel>Strict start</CardLabel>
            <span className="text-[17px] font-semibold">
              {strict ? 'On: the robot starts only when all of it is there' : 'Off: the robot starts with what answers'}
            </span>
            <p className="max-w-150 text-sm leading-5 text-muted">
              On, Activate stops if a motor, CAN interface or camera does not answer. Off, the robot comes up without
              it, and the header's tiles say what is missing. The sim has no CAN interfaces or devices to wait on, so
              strict start holds nothing up there.{' '}
              <InfoTip>
                Either way, Activate refuses a robot that is not the one configured, such as a motor of the wrong model.
              </InfoTip>
            </p>
          </div>
          <Switch
            checked={strict}
            disabled={preferences.value === undefined || action.pending !== null}
            onCheckedChange={(next) => void set(next)}
            aria-label="Strict start"
          />
        </div>
        <p className="text-[13px] text-muted">Takes effect at the next Activate.</p>
      </Card>
      <ErrorNote error={preferences.error ?? action.error} />
    </div>
  )
}
