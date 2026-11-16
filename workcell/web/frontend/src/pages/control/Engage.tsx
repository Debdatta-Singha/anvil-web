import { Hand, Link2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { call, client } from '@/api/client'
import { useEvents, type StreamEvent } from '@/api/stream'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Spinner'
import { useAction } from '@/lib/useAction'

/** Whether the followers mirror their leaders, read again whenever any controller is retuned. */
function useEngaged(): [boolean | null, () => void] {
  const [engaged, setEngaged] = useState<boolean | null>(null)
  const reload = useCallback(() => {
    call(client.GET('/api/v1/engagement')).then(
      (engagement) => setEngaged(engagement.engaged),
      () => setEngaged(null)
    )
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
  return [engaged, reload]
}

/** While the leader arms drive: disengage to hold the followers still and reposition the leaders, engage to move each
 *  follower to its leader and mirror again. It says what the followers do, in place of the hint under the record
 *  button. */
export function Engage() {
  const [engaged, reload] = useEngaged()
  const action = useAction()
  if (engaged === null) return null
  const put = (next: boolean) =>
    action.run(next ? 'engage' : 'disengage', async () => {
      await call(client.PUT('/api/v1/engagement', { body: { engaged: next } }))
      reload()
    })

  return (
    <div className="flex shrink-0 flex-col gap-1.5" data-testid="engage">
      <Button
        variant={engaged ? 'quiet' : 'dark'}
        className="h-12 rounded-lg text-[16px]"
        disabled={action.pending !== null}
        onClick={() => void put(!engaged)}
      >
        {action.pending !== null ? <Spinner /> : engaged ? <Hand /> : <Link2 />}
        {engaged ? 'Disengage' : 'Engage'}
      </Button>
      <span className="px-1 text-center text-[13px] text-muted">
        {engaged
          ? 'The followers mirror the leader arms. Disengage to hold them still and set the leaders down anywhere'
          : 'Disengaged: the followers hold still and the leaders float. Engage moves each follower to its leader'}
      </span>
      <ErrorNote error={action.error} />
    </div>
  )
}
