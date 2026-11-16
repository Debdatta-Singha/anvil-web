import { FlaskConical } from 'lucide-react'

import { cn } from '@/lib/utils'

// What the beaker says to whoever hovers it.
const MEANS = 'Experimental: it may not work every time, and may change or go away in an update'

/**
 * Marks whatever belongs to an experimental feature alone, wherever it shows, as a beaker: so it reads as one even with
 * the feature turned on.
 */
export function ExperimentalBadge({ className }: { className?: string }) {
  return (
    <span
      title={MEANS}
      aria-label={MEANS}
      role="img"
      className={cn(
        'inline-flex size-5 shrink-0 items-center justify-center rounded-[5px] border border-warn/30 bg-warn-bg text-warn',
        className
      )}
    >
      <FlaskConical className="size-3.5" />
    </span>
  )
}
