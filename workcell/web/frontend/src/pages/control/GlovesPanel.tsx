import { Lock } from 'lucide-react'
import { Link } from 'react-router'

import { useAlphaPreferences } from '@/api/alpha'
import { call, client } from '@/api/client'
import { HAND_CHANNELS, useGloves } from '@/api/gloves'
import { ErrorNote } from '@/components/ErrorNote'
import { Switch } from '@/components/ui/Switch'
import { useAction } from '@/lib/useAction'

// Fast enough that the bars follow the fingers.
const POLL_MS = 200

/** The RealHands driven from the UDCap gloves, with alpha on: whether they are, and each hand's six fingers as last
 *  read, open full and closed empty. A glove's A switches its side's Quest controller above. */
export function GlovesPanel() {
  const shown = useAlphaPreferences().udcap_gloves
  if (!shown) return null
  return <Panel />
}

function Panel() {
  const gloves = useGloves(POLL_MS)
  const action = useAction()
  const status = gloves.status
  if (status === null) return <ErrorNote error={gloves.error} />
  const paired = status.slots.filter((slot) => slot.glove !== null)
  const ready = status.hands.length > 0 && paired.some((slot) => slot.calibrated)
  const drive = (driving: boolean) =>
    void action.run('driving', async () =>
      gloves.set(await call(client.PUT('/api/v1/gloves/driving', { body: { driving } })))
    )

  return (
    <div className="flex shrink-0 flex-col gap-2" data-testid="gloves-panel">
      <label className="flex items-center justify-between gap-3 px-1 text-sm font-medium">
        RealHands follow the gloves
        <Switch
          checked={status.driving}
          disabled={action.pending !== null || (!status.driving && !ready)}
          onCheckedChange={(on) => drive(on)}
          aria-label="RealHands follow the gloves"
        />
      </label>
      {!ready && (
        <span className="px-1 text-[13px] text-muted">
          {status.receiver_error ??
            (paired.length === 0
              ? 'No glove is paired.'
              : status.hands.length === 0
                ? 'No RealHand found yet.'
                : 'No glove is calibrated.')}{' '}
          <Link to="/settings?tab=gloves" className="underline">
            Set them up
          </Link>
        </span>
      )}
      {paired.map((slot) => (
        <div key={slot.side} className="flex flex-col gap-1 px-1">
          <span className="flex items-center gap-1.5 text-[13px] font-medium capitalize">
            {slot.side}
            {slot.locked && <Lock className="size-3.5" aria-label="grasp lock on" />}
            {!slot.streaming && <span className="font-normal normal-case text-muted">· not streaming</span>}
          </span>
          <div className="grid grid-cols-6 gap-1">
            {HAND_CHANNELS.map((channel, index) => (
              <div key={channel} className="flex flex-col items-center gap-0.5" title={channel}>
                <div className="relative h-10 w-full overflow-hidden rounded-sm bg-surface">
                  <div
                    className="absolute inset-x-0 bottom-0 bg-accent"
                    style={{ height: `${slot.angles?.[index] ?? 0}%` }}
                  />
                </div>
                <span className="text-[10px] text-muted">{channel}</span>
              </div>
            ))}
          </div>
        </div>
      ))}
      <ErrorNote error={action.error} />
    </div>
  )
}
