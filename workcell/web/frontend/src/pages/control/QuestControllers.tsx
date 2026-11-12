import { useCallback, useEffect, useState } from 'react'

import { call, client, type Schemas } from '@/api/client'
import { useEvents, type StreamEvent } from '@/api/stream'
import { ErrorNote } from '@/components/ErrorNote'
import { Switch } from '@/components/ui/Switch'
import { useAction } from '@/lib/useAction'

const HANDS = [
  { hand: 'left', label: 'Left controller' },
  { hand: 'right', label: 'Right controller' },
] as const

/** Which Quest controllers may drive: off, one drives nothing however far its grip is squeezed, as a controller
 *  strapped to a glove needs, its mount holding the grip down. Shown before Activate too, so a controller can be
 *  switched off before it could ever take an arm. Read again whenever anything switches one, a glove button say. */
export function QuestControllers() {
  const [enabled, setEnabled] = useState<Schemas['QuestEnabled'] | null>(null)
  const action = useAction()
  const reload = useCallback(() => {
    call(client.GET('/api/v1/quest/enabled')).then(setEnabled, () => setEnabled(null))
  }, [])
  useEffect(reload, [reload])
  useEvents(
    useCallback(
      (event: StreamEvent) => {
        if (event.kind === 'settings') reload()
      },
      [reload]
    )
  )
  if (enabled === null) return null
  const put = (next: Schemas['QuestEnabled']) =>
    action.run('enabled', async () => setEnabled(await call(client.PUT('/api/v1/quest/enabled', { body: next }))))

  return (
    <div className="flex shrink-0 flex-col gap-1.5" data-testid="quest-controllers">
      {HANDS.map(({ hand, label }) => (
        <label key={hand} className="flex items-center justify-between gap-3 px-1 text-sm font-medium">
          {label}
          <Switch
            checked={enabled[hand]}
            disabled={action.pending !== null}
            onCheckedChange={(on) => void put({ ...enabled, [hand]: on })}
            aria-label={`${label} may drive`}
          />
        </label>
      ))}
      <span className="px-1 text-center text-[13px] text-muted">
        Off, a controller drives nothing however hard its grip is squeezed. On again with the grip held, it takes its
        arm from where it stands
      </span>
      <ErrorNote error={action.error} />
    </div>
  )
}
