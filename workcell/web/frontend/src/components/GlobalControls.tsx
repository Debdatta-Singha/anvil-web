import { Code2, Settings, WandSparkles } from 'lucide-react'
import { Link, useLocation } from 'react-router'

import { EStop } from '@/components/EStop'
import { NoticeBell } from '@/health/Notices'

const ICON_LINK =
  'flex size-11 shrink-0 items-center justify-center rounded-sm hover:bg-surface aria-[current=page]:bg-ink aria-[current=page]:text-white'

/**
 * What every page's bar ends with, in the same place on each so nothing jumps when the page changes: the E-stop, the
 * notifications, the setup guide, Developer and settings. A bar puts its own controls before it, never after.
 */
export function GlobalControls() {
  const { pathname } = useLocation()
  // The page these open is lit while it is the one shown, as a tab is.
  const at = (path: string) => (pathname.startsWith(path) ? 'page' : undefined)
  return (
    <div className="flex shrink-0 items-center gap-2" data-testid="global-controls">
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
