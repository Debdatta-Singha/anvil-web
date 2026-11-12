import type { Stored } from '@/api/teleop'
import { cn } from '@/lib/utils'

// Neutral until compressed, never a warning color: an episode left as recorded is fine as it is.
const STYLES: Record<Stored, string> = {
  Saved: 'border-line-strong bg-card text-muted',
  Queued: 'border-dashed border-faint text-muted',
  Compressing: 'animate-pulse border-transparent bg-[#ededea] text-ink-2',
  Compressed: 'border-transparent bg-[#e7f4ec] text-ok-ink',
}

/** Where an episode's camera video stands, as a badge: outlined until compressed, green once it is. */
export function StoredBadge({ stored }: { stored: Stored }) {
  return (
    <span className={cn('rounded-[7px] border px-[7px] py-px text-xs font-semibold whitespace-nowrap', STYLES[stored])}>
      {stored}
    </span>
  )
}
