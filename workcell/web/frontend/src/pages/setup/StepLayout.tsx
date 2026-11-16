import { ArrowRight } from 'lucide-react'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/Button'

/** A step's own content, scrolling, above its buttons, Back first where there is a step to go back to. */
export function StepLayout({
  title,
  lead,
  aside,
  onBack,
  actions,
  children,
}: {
  /** The step's heading; none for a step that draws its own. */
  title?: string
  lead?: ReactNode
  aside?: ReactNode
  onBack?: () => void
  actions: ReactNode
  children: ReactNode
}) {
  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-9 pt-2 pb-5 max-md:px-4">
        {(title !== undefined || aside !== undefined) && (
          <div className="flex items-end justify-between gap-4">
            <div className="flex flex-col gap-2">
              {title !== undefined && (
                <h2 className="text-[32px] leading-[38px] font-semibold tracking-tight">{title}</h2>
              )}
              {lead && <p className="max-w-160 text-base leading-6 text-muted">{lead}</p>}
            </div>
            {aside}
          </div>
        )}
        {children}
      </div>
      <div className="flex min-h-20 shrink-0 flex-wrap items-center justify-end gap-2.5 border-t border-line py-3.5 pr-6 pl-9 max-md:px-4">
        {onBack && (
          <Button variant="quiet" size="md" className="h-13 px-5.5 text-base font-medium" onClick={onBack}>
            Back
          </Button>
        )}
        {actions}
      </div>
    </>
  )
}

/** The step's way on: dark, with the arrow, `label` saying what pressing it does when it does more than go on. */
export function NextButton({
  label = 'Continue',
  disabled,
  variant = 'dark',
  onClick,
  icon,
}: {
  label?: string
  disabled?: boolean
  variant?: 'dark' | 'danger' | 'primary'
  onClick: () => void
  icon?: ReactNode
}) {
  return (
    <Button variant={variant} size="md" className="h-13 px-6 text-base" disabled={disabled} onClick={onClick}>
      {icon}
      {label}
      {icon === undefined && <ArrowRight className="size-4.5" />}
    </Button>
  )
}
