import { Spinner } from '@/components/ui/Spinner'
import { cn } from '@/lib/utils'

/**
 * Why a control is greyed while the CAN interfaces are read, by the survey of what is on them or by the check of the
 * arms chosen: the one spinner and the one sentence, beside each control it holds, wherever the robot editor shows.
 */
export function CanReading({ className }: { className?: string }) {
  return (
    <span role="status" className={cn('flex items-center gap-2 text-sm text-muted', className)}>
      <Spinner className="size-4" />
      Reading the CAN interfaces…
    </span>
  )
}
