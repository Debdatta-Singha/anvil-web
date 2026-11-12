import { cn } from '@/lib/utils'

/** Marks a feature still in alpha wherever it shows, so it reads as one even with alpha features on. */
export function AlphaBadge({ className }: { className?: string }) {
  return (
    <span
      title="In alpha: it may not work every time, and may change or go away in an update"
      className={cn(
        'inline-flex shrink-0 items-center rounded-[5px] border border-warn/30 bg-warn-bg px-1.5 text-[11px] leading-4.5 font-semibold tracking-wide text-warn uppercase',
        className
      )}
    >
      Alpha
    </span>
  )
}
