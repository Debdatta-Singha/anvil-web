import logoSvg from '@/assets/anvil-logo.svg?raw'
import { cn } from '@/lib/utils'

// One object for every render: React 19 sets the inner HTML again for a new one, though its text is the same.
const LOGO_HTML = { __html: logoSvg }

/** The anvil mark beside the wordmark, as the design sets it. */
export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn('flex items-center gap-2.5', className)}>
      <span aria-hidden className="size-7 [&>svg]:size-full" dangerouslySetInnerHTML={LOGO_HTML} />
      <span className="text-2xl font-bold tracking-[-0.03em]">anvil</span>
    </span>
  )
}
