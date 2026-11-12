import type { Health } from '@/api/motors'
import { cn } from '@/lib/utils'

const PILLS: Record<Health, string> = {
  ok: 'bg-[#e7f4ec] text-ok-ink',
  disabled: 'bg-surface-2 text-muted',
  off: 'bg-surface-2 text-muted',
  fault: 'bg-[#fde7e5] text-bad-ink',
  unreachable: 'bg-[#fbecea] text-[#8e3b34]',
}

/** A motor's status as a pill colored by its health. */
export function HealthPill({ health, label, className }: { health: Health; label: string; className?: string }) {
  return (
    <span
      className={cn(
        'shrink-0 justify-self-start rounded-[8px] px-2.5 py-1 text-[13px] font-semibold whitespace-nowrap',
        PILLS[health],
        className
      )}
    >
      {label}
    </span>
  )
}
