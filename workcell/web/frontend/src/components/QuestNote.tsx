import { Gamepad2, TriangleAlert } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { useEvents, type StreamEvent } from '@/api/stream'
import { cn, sentence } from '@/lib/utils'

// How long the note stays after the last press, then how long it takes to fade: long enough for whoever pressed the
// button to look over and read it.
const SHOWN_MS = 4000
const FADE_MS = 1000
// One press can change more than one thing, both arms' locks say; the latest few are said together.
const MAX_LINES = 3

/**
 * What a headset button just did, a mode it switched, a controller it turned on or off or an episode it marked, or why
 * one was refused, on every page for a few seconds, as the gains' ramp says a retune.
 */
export function QuestNote() {
  const [said, setSaid] = useState<StreamEvent[]>([])
  const [fading, setFading] = useState(false)
  useEvents(
    useCallback((event: StreamEvent) => {
      if (event.kind !== 'headset' && event.kind !== 'refused') return
      setSaid((before) => [...before, event].slice(-MAX_LINES))
      setFading(false)
    }, [])
  )
  useEffect(() => {
    if (said.length === 0) return
    const timer = setTimeout(() => (fading ? setSaid([]) : setFading(true)), fading ? FADE_MS : SHOWN_MS)
    return () => clearTimeout(timer)
  }, [said, fading])

  if (said.length === 0) return null
  const refused = said.at(-1)?.kind === 'refused'
  return (
    <div
      role="status"
      data-testid="quest-note"
      className={cn(
        'pointer-events-none flex w-[min(560px,calc(100vw-32px))] items-center gap-3 rounded-lg border bg-card px-5 py-4 shadow-2xl transition-opacity ease-out',
        refused ? 'border-warn/60' : 'border-accent/60',
        fading ? 'opacity-0' : 'opacity-100'
      )}
      style={{ transitionDuration: `${FADE_MS}ms` }}
    >
      <span
        className={cn(
          'flex size-9 shrink-0 items-center justify-center rounded-full',
          refused ? 'bg-warn-bg text-warn' : 'bg-accent/15 text-ink'
        )}
      >
        {refused ? <TriangleAlert className="size-5" /> : <Gamepad2 className="size-5" />}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        {said.map((event) => (
          <span
            key={`${event.t_ns}-${event.message}`}
            className={cn('text-base font-semibold', event.kind === 'refused' && 'text-warn')}
          >
            {sentence(event.message)}
          </span>
        ))}
        <span className="truncate text-xs text-muted">
          {refused ? 'A Quest button, refused' : 'From a Quest button'}
        </span>
      </span>
    </div>
  )
}
