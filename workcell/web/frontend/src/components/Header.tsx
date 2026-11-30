import { ArrowLeft, TriangleAlert } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router'

import { call, client } from '@/api/client'
import { BoxAddress } from '@/components/BoxAddress'
import { BarLine } from '@/components/GlobalControls'
import { RecordingBadge } from '@/components/RecordingBadge'
import { RobotButtons } from '@/components/RobotRun'
import { raisedOn } from '@/health/categories'
import { useHealth } from '@/health/context'

/**
 * What stopped the robot or leaves it undrivable, on the pages that have neither the command center's banner nor its
 * tiles: the worst of it in a chip, opening the details that explain it; nothing while all is well.
 */
export function ProblemChip() {
  const { categories, open } = useHealth()
  const raised = raisedOn(categories, 'banner')
  const worst = raised[0]
  if (worst === undefined) return null
  return (
    <button
      type="button"
      onClick={() => open(worst.category)}
      title={raised.map(({ problem }) => problem.text).join('\n')}
      data-testid="fault"
      className="flex h-9 max-w-56 shrink-0 cursor-pointer items-center gap-2 rounded-sm bg-bad px-3 text-sm font-semibold text-white hover:bg-bad-ink"
    >
      <TriangleAlert className="size-4 shrink-0" />
      {/* Its words only where the bar has room for them beside the robot's buttons: on the box's screen, the icon. */}
      <span className="truncate max-xl:sr-only">{worst.problem.text}</span>
    </button>
  )
}

// What is running on the machine, asked once per page load: it changes only with an update, which restarts the backend.
let versionOnce: Promise<string> | null = null

/** The release running on the machine, in every bar, so a report of a fault says what it was on. */
export function Version() {
  const [version, setVersion] = useState<string | null>(null)
  useEffect(() => {
    versionOnce ??= call(client.GET('/api/v1/system')).then((system) => system.anvil_version)
    versionOnce.then(setVersion, () => {
      versionOnce = null
    })
  }, [])
  if (version === null) return null
  return (
    <span className="font-mono text-[11px] leading-4 text-muted" title="The anvil release on the robot’s computer">
      v{version}
    </span>
  )
}

/**
 * The bar on top of the pages beside the command center and Settings: back to it on the left with the page's own
 * controls, the robot and its own buttons on the right. The page's title and controls keep their line whole, the rest
 * wrapping under them where it is short of room.
 */
export function Header({ title, children }: { title: string; children?: ReactNode }) {
  return (
    // As tall as the command center's bar, so the global controls sit where they sit there.
    <header className="shrink-0 border-b border-line bg-card py-2.5 pr-4 pl-2">
      <BarLine>
        <div className="flex h-12 min-w-0 flex-auto items-center gap-2">
          <Link
            to="/"
            className="flex h-11 shrink-0 items-center gap-1.5 rounded-sm px-3 font-medium whitespace-nowrap hover:bg-surface"
          >
            <ArrowLeft className="size-5" />
            Command Center
          </Link>
          <span aria-hidden className="h-5.5 w-px shrink-0 bg-line-strong" />
          <h1 className="truncate px-2 text-lg font-semibold">{title}</h1>
          {children}
        </div>
        <BoxAddress />
        <Version />
        <ProblemChip />
        <RecordingBadge />
        <RobotButtons compact />
      </BarLine>
    </header>
  )
}
