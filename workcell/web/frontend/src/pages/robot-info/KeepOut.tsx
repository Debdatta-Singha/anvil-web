import { Settings2 } from 'lucide-react'
import { Link } from 'react-router'

import type { Schemas } from '@/api/client'
import { actionLabel, type CollisionBox } from '@/api/collisions'
import { cn } from '@/lib/utils'
import { ExperimentalBadge } from '@/components/ui/ExperimentalBadge'

import type { Tone } from './clearance'

const TONE_TEXT: Record<Tone, string> = { clear: 'text-muted', near: 'text-warn', inside: 'text-bad-ink' }

function gapLabel(gap: Schemas['KeepOutGap'] | undefined): string {
  if (gap === undefined) return 'measured while the robot is active'
  if (gap.distance_m === 0) return `${gap.link} is inside`
  const cm = gap.distance_m * 100
  return `${cm.toFixed(cm < 10 ? 1 : 0)} cm from ${gap.link}`
}

/** The boxes the arms are kept out of, each in its color with how near the arms stand and what closing on it does. */
export function KeepOutCard({
  boxes,
  tones,
  gaps,
  live,
}: {
  boxes: CollisionBox[]
  tones: Map<string, Tone>
  gaps: Map<string, Schemas['KeepOutGap']>
  live: boolean
}) {
  return (
    <div className="flex w-full shrink-0 flex-col gap-1 rounded-md border border-line px-3.5 py-3">
      <span className="mb-0.5 flex items-center justify-between text-xs font-semibold text-muted">
        <span className="flex items-center gap-1.5">
          Keep-out boxes <ExperimentalBadge />
        </span>
        <Link
          to="/settings?tab=collisions"
          className="-my-2 -mr-2 flex h-8 items-center gap-1.5 rounded-sm px-2 text-xs hover:bg-surface hover:text-ink"
        >
          <Settings2 className="size-3.5" />
          Configure
        </Link>
      </span>
      {boxes.length === 0 && (
        <span className="text-[13px] leading-[18px] text-muted">
          Space the arms stay out of: a table, a wall, a fixture. Add boxes under Settings, Collisions.
        </span>
      )}
      {boxes.map((box) => (
        <div key={box.name} className="flex min-h-8 items-center gap-2 text-[13px]">
          <span className="size-2.5 shrink-0 rounded-[3px]" style={{ backgroundColor: box.rule.color }} />
          <span className="shrink-0 font-medium">{box.name}</span>
          <span className="shrink-0 text-subtle">{actionLabel(box.rule.action)}</span>
          <span className={cn('min-w-0 truncate', TONE_TEXT[tones.get(box.name) ?? 'clear'])}>
            {live && box.rule.action !== 'off' ? gapLabel(gaps.get(box.name)) : ''}
          </span>
        </div>
      ))}
    </div>
  )
}
