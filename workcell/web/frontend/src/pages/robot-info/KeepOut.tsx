import { Link } from 'react-router'

import type { Schemas } from '@/api/client'
import { actionLabel, type CollisionBox } from '@/api/collisions'
import { cn } from '@/lib/utils'

import type { Tone } from './clearance'

const TONE_TEXT: Record<Tone, string> = { clear: 'text-muted', near: 'text-warn', inside: 'text-bad-ink' }

function gapLabel(gap: Schemas['KeepOutGap'] | undefined): string {
  if (gap === undefined) return 'measured while the robot is active'
  if (gap.distance_m === 0) return `${gap.link} is inside`
  return `${(gap.distance_m * 1000).toFixed(0)} mm from ${gap.link}`
}

/**
 * The boxes the arms are kept out of, under the Collisions card: each in its color with what closing on it does and how
 * near the arms stand, or a line saying there are none, with the way to add one.
 */
export function KeepOutRows({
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
  if (boxes.length === 0) {
    return (
      <span className="flex items-center gap-1.5 text-[13px] leading-[18px] text-muted">
        No keep-out boxes ·
        <Link to="/settings?tab=collisions" className="font-medium text-ink underline underline-offset-2">
          Add one
        </Link>
      </span>
    )
  }
  return (
    <div className="flex flex-col">
      <span className="text-[13px] text-muted">Keep-out boxes</span>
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
