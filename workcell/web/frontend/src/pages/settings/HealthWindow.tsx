import { useCallback } from 'react'

import { call, client, type Schemas } from '@/api/client'
import { ErrorNote } from '@/components/ErrorNote'
import { Card, CardLabel } from '@/components/ui/Card'
import { useHealth } from '@/health/context'
import { useAction } from '@/lib/useAction'
import { cn } from '@/lib/utils'

import { useLoaded } from '../robot-info/data'
import { NumberField } from './NumberField'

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

/**
 * What the header's CAN and camera health count the frames lost over, the share lost past which they say so, and the
 * share of an episode's data lost past which its dot turns red.
 */
export function HealthWindow() {
  const preferences = useLoaded(loadPreferences)
  const action = useAction()
  const window = preferences.value?.health_window ?? 'episode'
  const { reload } = preferences
  // The header and the episodes' dots read the preferences the page holds, so they take a change at once.
  const { reloadWorkcell } = useHealth()
  const set = useCallback(
    (name: string, body: Partial<Schemas['Preferences']>) =>
      action.run(name, async () => {
        await call(client.PATCH('/api/v1/preferences', { body }))
        reload()
        reloadWorkcell()
      }),
    [action, reload, reloadWorkcell]
  )
  const disabled = preferences.value === undefined || action.pending !== null

  return (
    <div className="flex flex-col gap-4">
      <Card className="gap-4">
        <div className="flex flex-col gap-1">
          <CardLabel>Count lost frames over</CardLabel>
          <span className="text-[17px] font-semibold">{WINDOWS.find(({ id }) => id === window)?.summary}</span>
          <p className="max-w-150 text-sm leading-5 text-muted">
            The CAN tile turns red, and the camera tile yellow, when more than the share below of frames were lost over
            this window.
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
              onClick={() => void set('health_window', { health_window: id })}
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
      <LostShare
        label="Header: frames lost"
        said={(pct) => `The header warns past ${pct}% of frames lost`}
        about="How much of the drives’ CAN frames, or a camera’s frames, may be lost over the window above before the header’s tile says so. 0 to 100%."
        value={preferences.value?.health_lost_pct}
        disabled={disabled}
        onCommit={(pct) => void set('health_lost_pct', { health_lost_pct: pct })}
      />
      <LostShare
        label="Episodes: data lost"
        said={(pct) => `An episode’s dot turns red past ${pct}% of its data lost`}
        about="How much of an episode’s joint or image data may be lost before its dot, in every list of episodes, turns from amber to red. 0 to 100%."
        value={preferences.value?.episode_lost_pct}
        disabled={disabled}
        onCommit={(pct) => void set('episode_lost_pct', { episode_lost_pct: pct })}
      />
      <ErrorNote error={preferences.error ?? action.error} />
    </div>
  )
}

/** One share of frames lost, in percent, with what it decides. */
function LostShare({
  label,
  said,
  about,
  value,
  disabled,
  onCommit,
}: {
  label: string
  said: (pct: number) => string
  about: string
  value: number | undefined
  disabled: boolean
  onCommit: (pct: number) => void
}) {
  return (
    <Card className="gap-4">
      <div className="flex items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <CardLabel>{label}</CardLabel>
          <span className="text-[17px] font-semibold">{value === undefined ? label : said(value)}</span>
          <p className="max-w-150 text-sm leading-5 text-muted">{about}</p>
        </div>
        <label className="flex shrink-0 items-center gap-2 text-sm text-muted">
          <NumberField
            label={`${label}, percent`}
            className="w-24"
            value={value}
            disabled={disabled}
            onCommit={onCommit}
          />
          %
        </label>
      </div>
    </Card>
  )
}
