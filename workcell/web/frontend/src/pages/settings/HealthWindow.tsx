import { useCallback } from 'react'

import { call, client, type Schemas } from '@/api/client'
import { ErrorNote } from '@/components/ErrorNote'
import { Card, CardLabel } from '@/components/ui/Card'
import { GOOD_PCT_MIN } from '@/health/categories'
import { useAction } from '@/lib/useAction'
import { cn } from '@/lib/utils'

import { useLoaded } from '../robot-info/data'

type Window = Schemas['HealthWindow']

const loadPreferences = () => call(client.GET('/api/v1/preferences'))

const WINDOWS: { id: Window; label: string; summary: string }[] = [
  {
    id: 'episode',
    label: 'Per episode',
    summary: 'Per episode: frames lost count while an episode records, from its start',
  },
  { id: '10s', label: 'Last 10 s', summary: 'Last 10 s: frames lost count always, over the last 10 seconds' },
  { id: '60s', label: 'Last 60 s', summary: 'Last 60 s: frames lost count always, over the last minute' },
]

/** What the header's CAN and camera health count the frames lost over. */
export function HealthWindow() {
  const preferences = useLoaded(loadPreferences)
  const action = useAction()
  const window = preferences.value?.health_window ?? 'episode'
  const { reload } = preferences
  const set = useCallback(
    (next: Window) =>
      action.run('health_window', async () => {
        await call(client.PATCH('/api/v1/preferences', { body: { health_window: next } }))
        reload()
      }),
    [action, reload]
  )
  const disabled = preferences.value === undefined || action.pending !== null

  return (
    <div className="flex flex-col gap-4">
      <Card className="gap-4">
        <div className="flex flex-col gap-1">
          <CardLabel>Count lost frames over</CardLabel>
          <span className="text-[17px] font-semibold">{WINDOWS.find(({ id }) => id === window)?.summary}</span>
          <p className="max-w-150 text-sm leading-5 text-muted">
            The CAN health and Camera health tiles show the live rate, and turn red when more than {100 - GOOD_PCT_MIN}%
            of the drives&rsquo; CAN frames, or of a camera&rsquo;s frames, were lost over this window, or when the rate
            falls too low. Between episodes, per episode counts nothing lost and judges the rate alone.
          </p>
        </div>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Count lost frames over">
          {WINDOWS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={id === window}
              disabled={disabled}
              onClick={() => void set(id)}
              className={cn(
                'flex h-11 cursor-pointer items-center rounded-sm px-3.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-40',
                id === window ? 'bg-ink text-white' : 'bg-surface text-ink hover:bg-surface-2'
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </Card>
      <ErrorNote error={preferences.error ?? action.error} />
    </div>
  )
}
