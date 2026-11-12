import * as React from 'react'

import { cn } from '@/lib/utils'

function Card({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="card" className={cn('flex flex-col gap-3 rounded-lg bg-card p-5', className)} {...props} />
}

function CardLabel({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="card-label" className={cn('text-[13px] font-semibold text-muted', className)} {...props} />
}

export { Card, CardLabel }
