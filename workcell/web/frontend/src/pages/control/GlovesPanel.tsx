import { Link } from 'react-router'

import { useExperimental } from '@/api/experimental'
import { call, client } from '@/api/client'
import { GLOVE_MODES, HAND_CHANNELS, useGloves, type GloveMode, type GloveSide } from '@/api/gloves'
import { useQuestEnabled } from '@/api/teleop'
import { ErrorNote } from '@/components/ErrorNote'
import { ExperimentalBadge } from '@/components/ui/ExperimentalBadge'
import { useAction } from '@/lib/useAction'
import { cn } from '@/lib/utils'

// Fast enough that the bars follow the fingers.
const POLL_MS = 200

/** The RealHands driven from the UDCap gloves, with that experimental feature on: a toggle for each Quest controller,
 *  which a glove's A also flips, each hand's mode, which its glove's B switches too, whether the hand answers, and its
 *  six fingers as last made, open full and closed empty. */
export function GlovesPanel() {
  const shown = useExperimental().udcap_gloves
  if (!shown) return null
  return <Panel />
}

function Panel() {
  const gloves = useGloves(POLL_MS)
  const action = useAction()
  const quest = useQuestEnabled()
  const status = gloves.status
  const enabled = quest.enabled
  if (status === null) return <ErrorNote error={gloves.error} />
  const paired = status.slots.filter((slot) => slot.glove !== null)
  const ready = status.hands.length > 0 && paired.some((slot) => slot.calibrated)
  const switchMode = (side: GloveSide, mode: GloveMode) =>
    void action.run(`mode-${side}`, async () =>
      gloves.set(await call(client.PUT('/api/v1/gloves/mode', { body: { side, mode } })))
    )

  return (
    <div className="flex shrink-0 flex-col gap-2" data-testid="gloves-panel">
      <span className="flex items-center gap-1.5 px-1 text-sm font-medium">
        Gloves <ExperimentalBadge />
      </span>
      <div className="grid grid-cols-2 gap-1.5">
        {(['left', 'right'] as const).map((hand) => (
          <Toggle
            key={hand}
            label={hand === 'left' ? 'Left Quest' : 'Right Quest'}
            on={enabled?.[hand] ?? false}
            disabled={enabled === null || quest.action.pending !== null}
            onChange={(on) => enabled !== null && quest.put({ ...enabled, [hand]: on })}
          />
        ))}
      </div>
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
      {paired.map((slot) => {
        const hand = status.hands.find((found) => found.side === slot.side)
        return (
          <div key={slot.side} className="flex flex-col gap-1 px-1">
            <div className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 flex-col">
                <span className="text-[13px] font-medium capitalize">{slot.side}</span>
                {!slot.streaming && <span className="text-[12px] text-muted">Glove not streaming</span>}
                {hand === undefined ? (
                  <span className="text-[12px] text-muted">No RealHand found</span>
                ) : (
                  !hand.driven && (
                    <span className="text-[12px] text-bad-ink" title={hand.error ?? undefined}>
                      Hand not answering
                    </span>
                  )
                )}
              </span>
              <div
                role="radiogroup"
                aria-label={`${slot.side} hand mode`}
                className="flex shrink-0 rounded-md bg-surface p-0.5"
              >
                {GLOVE_MODES.map(({ mode, label }) => (
                  <button
                    key={mode}
                    type="button"
                    role="radio"
                    aria-checked={slot.mode === mode}
                    disabled={action.pending !== null || !slot.calibrated}
                    onClick={() => switchMode(slot.side, mode)}
                    className={cn(
                      'min-w-14 cursor-pointer rounded-[5px] px-2.5 py-1 text-[13px] font-medium disabled:cursor-not-allowed',
                      slot.mode === mode ? 'bg-ink text-white' : 'text-muted hover:text-ink disabled:hover:text-muted'
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className={cn('grid grid-cols-6 gap-1', slot.mode === 'off' && 'opacity-40')}>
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
        )
      })}
      <ErrorNote error={action.error ?? quest.action.error} />
    </div>
  )
}

/** A small on/off pill, filled while on. */
function Toggle({
  label,
  on,
  disabled,
  onChange,
}: {
  label: string
  on: boolean
  disabled: boolean
  onChange: (on: boolean) => unknown
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={cn(
        'cursor-pointer rounded-full border px-2 py-1 text-[13px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40',
        on ? 'border-ink bg-ink text-white' : 'border-line-strong text-muted'
      )}
    >
      {label}
    </button>
  )
}
