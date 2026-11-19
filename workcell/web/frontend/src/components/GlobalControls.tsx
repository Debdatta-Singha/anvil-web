import { Code2, Settings, WandSparkles } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link, useLocation } from 'react-router'

import { EStop } from '@/components/EStop'
import { NoticeBell } from '@/health/Notices'

const ICON_LINK =
  'flex size-11 shrink-0 items-center justify-center rounded-sm hover:bg-surface aria-[current=page]:bg-ink aria-[current=page]:text-white'

/**
 * A bar's top line: its own controls, then the global ones, which sit at its right end in the same place on every page
 * so nothing jumps when the page changes. The bar's own controls wrap onto lines under theirs rather than push them; a
 * narrow window gives the global controls the first line to themselves.
 */
export function BarLine({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-2 max-sm:flex-wrap">
      <div className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-2 max-sm:basis-full">{children}</div>
      <GlobalControls />
    </div>
  )
}

/**
 * What every page's bar ends with: the E-stop, the notifications, the setup guide, Developer and settings. A bar puts
 * its own controls before it, never after.
 */
function GlobalControls() {
  const { pathname } = useLocation()
  // The page these open is lit while it is the one shown, as a tab is.
  const at = (path: string) => (pathname.startsWith(path) ? 'page' : undefined)
  return (
    <div
      className="flex h-12 shrink-0 items-center gap-2 max-sm:order-first max-sm:ml-auto"
      data-testid="global-controls"
    >
      <EStop />
      <NoticeBell />
      <Link to="/setup" aria-current={at('/setup')} aria-label="Setup guide" title="Setup guide" className={ICON_LINK}>
        <WandSparkles className="size-5" />
      </Link>
      <Link
        to="/developer"
        aria-current={at('/developer')}
        aria-label="Developer"
        title="Developer: coding agents, the SDK and the API"
        className={ICON_LINK}
      >
        <Code2 className="size-5" />
      </Link>
      <Link to="/settings" aria-current={at('/settings')} aria-label="Settings" title="Settings" className={ICON_LINK}>
        <Settings className="size-5" />
      </Link>
    </div>
  )
}
