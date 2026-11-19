import * as Popover from '@radix-ui/react-popover'
import { Info } from 'lucide-react'
import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

/** The detail a setting's short line leaves out, behind an info dot and `label`, read only by whoever asks for it. */
export function InfoTip({ label, children, className }: { label?: string; children: ReactNode; className?: string }) {
  return (
    <Popover.Root>
      <Popover.Trigger
        className={cn(
          'inline-flex cursor-pointer items-center gap-1 align-middle text-sm font-medium text-muted hover:text-ink',
          className
        )}
        aria-label={label ?? 'More about this'}
      >
        {label}
        <Info className="size-4" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={6}
          // Left where it is, focus keeps moving on with Tab rather than sitting in the tip.
          onOpenAutoFocus={(event) => event.preventDefault()}
          className="z-50 max-w-80 rounded-lg border border-line bg-card p-3.5 text-sm leading-5 text-ink-2 shadow-xl"
        >
          {children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
