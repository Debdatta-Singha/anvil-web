import { ArrowLeft, TriangleAlert, Wifi, WifiOff } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router'

import { call, client } from '@/api/client'
import { faultOf, useEventLog, useRobot } from '@/api/robot'
import { useConnected } from '@/api/stream'
import { BoxAddress } from '@/components/BoxAddress'
import { GlobalControls } from '@/components/GlobalControls'
import { RecordingBadge } from '@/components/RecordingBadge'
import { RobotButtons } from '@/components/RobotRun'
import { jointLabel } from '@/pages/control/glance'

const chip = 'flex h-9 items-center gap-2 rounded-sm bg-surface px-3 text-sm font-medium whitespace-nowrap'

/**
 * The one fault indicator, on every page: red while the robot has stopped on a fault or a drive reports one, linking
 * to Robot's errors, where it is explained.
 */
export function FaultIndicator() {
  const robot = useRobot()
  const fault = faultOf(robot)
  const drives = robot?.faults ?? []
  const lastFault = useEventLog().find((event) => event.kind === 'fault')
  if (fault === null && drives.length === 0) return null
  const title =
    fault !== null
      ? (lastFault?.message ?? fault)
      : drives.map((joint) => `${joint.arm} ${jointLabel(joint.joint)}: ${joint.status}`).join('\n')
  return (
    <Link
      to="/info?view=errors"
      title={title}
      data-testid="fault"
      className="flex h-9 items-center gap-2 rounded-sm bg-bad px-3 text-sm font-semibold text-white hover:bg-bad-ink hover:text-white"
    >
      <TriangleAlert className="size-4" />
      {fault !== null ? 'Fault' : `${drives.length} drive ${drives.length === 1 ? 'fault' : 'faults'}`}
    </Link>
  )
}

// What is running on the machine, asked once per page load: it changes only with an update, which restarts the backend.
let versionOnce: Promise<string> | null = null

/** The release running on the machine, beside the fault indicator, so a report of a fault says what it was on. */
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
    <span className="font-mono text-[11px] leading-4 text-muted" title="The anvil release on this machine">
      v{version}
    </span>
  )
}

/** Whether the page reaches the machine, as an icon: the bar keeps its room for the robot's buttons. */
function ConnectionChip() {
  const connected = useConnected()
  return (
    <span className={chip} title={connected ? 'Connected to the machine' : 'Reconnecting to the machine…'}>
      {connected ? <Wifi className="size-4" /> : <WifiOff className="size-4 text-bad" />}
    </span>
  )
}

/**
 * The bar on top of the pages beside the command center and Settings: back to it on the left with the page's own
 * controls, the robot and its own buttons on the right.
 */
export function Header({ title, children }: { title: string; children?: ReactNode }) {
  return (
    // Wraps in a narrow window, so the e-stop at its end stays on screen.
    <header className="box-content flex min-h-16 shrink-0 items-center justify-between gap-3 border-b border-line bg-card pr-4 pl-2 max-sm:flex-wrap max-sm:py-2">
      <div className="flex min-w-0 items-center gap-2">
        <Link to="/" className="flex h-11 items-center gap-1.5 rounded-sm px-3 font-medium hover:bg-surface">
          <ArrowLeft className="size-5" />
          Home
        </Link>
        <span aria-hidden className="h-5.5 w-px bg-line-strong" />
        <h1 className="truncate px-2 text-lg font-semibold">{title}</h1>
        {children}
      </div>
      <div className="flex shrink-0 items-center gap-2 max-sm:flex-wrap max-sm:justify-end">
        <BoxAddress />
        <Version />
        <FaultIndicator />
        <RecordingBadge />
        <ConnectionChip />
        <RobotButtons compact />
        <GlobalControls />
      </div>
    </header>
  )
}
