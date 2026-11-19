import * as DialogPrimitive from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import * as React from 'react'

import { cn } from '@/lib/utils'

const Dialog = DialogPrimitive.Root
const DialogTrigger = DialogPrimitive.Trigger
const DialogClose = DialogPrimitive.Close

/** Whether a press outside a dialog landed on the e-stop, which it stays open through. */
function onEStop(event: { target: EventTarget | null }): boolean {
  return event.target instanceof Element && event.target.closest('[data-estop]') !== null
}

function DialogContent({
  className,
  children,
  title,
  description,
  onInteractOutside,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & { title: string; description?: string }) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-ink/40" />
      <DialogPrimitive.Content
        className={cn(
          // Clipped to its corners, its title kept in place and the rest scrolling under it, so a scroll bar runs
          // inside the dialog rather than over its rounded edge. Centered under the bar's top line, where the e-stop
          // drawn over it would cover its close button.
          'fixed top-[calc(50%+26px)] left-1/2 z-50 flex max-h-[calc(100dvh-84px)] w-[calc(100vw-32px)] max-w-xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl bg-card shadow-xl',
          className
        )}
        onInteractOutside={(event) => {
          if (onEStop(event)) event.preventDefault()
          else onInteractOutside?.(event)
        }}
        {...props}
      >
        <div className="flex shrink-0 items-start justify-between gap-4 px-6 pt-6 pb-4">
          <div className="flex flex-col gap-1">
            <DialogPrimitive.Title className="text-xl font-semibold">{title}</DialogPrimitive.Title>
            {description ? (
              <DialogPrimitive.Description className="text-[15px] text-muted">
                {description}
              </DialogPrimitive.Description>
            ) : (
              <DialogPrimitive.Description className="sr-only">{title}</DialogPrimitive.Description>
            )}
          </div>
          <DialogPrimitive.Close
            aria-label="Close"
            className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-sm hover:bg-surface"
          >
            <X className="size-5" />
          </DialogPrimitive.Close>
        </div>
        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-6 pb-6">{children}</div>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  )
}

export { Dialog, DialogClose, DialogContent, DialogTrigger }
