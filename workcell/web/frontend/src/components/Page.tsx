import type { ReactNode } from 'react'

import { StatusStrip } from '@/health/Notices'
import { cn } from '@/lib/utils'

import { Header } from './Header'
import { RunNotes } from './RobotRun'

/** A page: the header, then what is off-nominal, then the page's own content filling what is left of the screen. */
export function Page({
  title,
  header,
  className,
  children,
}: {
  title: string
  header?: ReactNode
  className?: string
  children: ReactNode
}) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <Header title={title}>{header}</Header>
      <main className={cn('flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 pt-5 pb-4', className)}>
        <StatusStrip />
        <RunNotes />
        {children}
      </main>
    </div>
  )
}
