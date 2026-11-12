import { ArrowLeft, TriangleAlert, Wifi, WifiOff } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router'

import { call, client } from '@/api/client'
import { faultOf, PHASE_LABELS, useEventLog, useRobot } from '@/api/robot'
import { useConnected, useTopic } from '@/api/stream'
import { BoxAddress } from '@/components/BoxAddress'
import { GlobalControls } from '@/components/GlobalControls'
import { Dot, type Tone } from '@/components/ui/Dot'

// Enough for the indicator to show within a second of a start from the headset.
const RECORDING_RATE_HZ = 2

function useClock(): string {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 5000)
    return () => clearInterval(timer)
  }, [])
  return now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
}

const chip = 'flex h-9 items-center gap-2 rounded-sm bg-surface px-3 text-sm font-medium whitespace-nowrap'

function PhaseChip() {
  const robot = useRobot()
  if (robot === undefined) {
    return (
      <span className={chip}>
        <Dot tone="off" />
        Robot unknown
      </span>
    )
  }
  const tone: Tone =
    robot.phase === 'failed' || robot.phase === 'estopped'
      ? 'bad'
      : robot.phase === 'up'
        ? 'ok'
        : robot.phase === 'down'
          ? 'off'
          : 'busy'
  const homed = robot.phase === 'up' ? (robot.homed ? ' · homed' : ' · not homed') : ''
  return (
    <span className={chip} data-testid="phase">
      <Dot tone={tone} />
      Robot {PHASE_LABELS[robot.phase].toLowerCase()}
      {homed}
    </span>
  )
}

/**
 * The one fault indicator, on every page: red while the robot has stopped on a fault or a drive reports one, linking
 * to Robot info's errors, where it is explained.
 */
function FaultIndicator() {
  const robot = useRobot()
  const fault = faultOf(robot)
  const drives = robot?.faults ?? []
  const lastFault = useEventLog().find((event) => event.kind === 'fault')
  if (fault === null && drives.length === 0) return null
  const title =
    fault !== null
      ? (lastFault?.message ?? fault)
      : drives.map((joint) => `${joint.arm} ${joint.joint}: ${joint.status}`).join('\n')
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

/**
 * An episode being recorded, on the pages the command center's tiles are not on: started from the headset or left
 * running, it is otherwise invisible from the page the operator is on.
 */
function RecordingIndicator() {
  const recording = useTopic('recording', RECORDING_RATE_HZ)?.data
  if (recording?.recording !== true) return null
  return (
    <Link
      to="/"
      title={`Recording into ${recording.session ?? 'a session'}: open the command center to stop it`}
      data-testid="recording"
      className="flex h-9 items-center gap-2 rounded-sm bg-ink px-3 text-sm font-bold tracking-[0.08em] text-white hover:text-white"
    >
      <span className="size-2.5 animate-pulse rounded-full bg-bad" />
      REC
    </Link>
  )
}

// What is running on the box, asked once per page load: it changes only with an update, which restarts the backend.
let versionOnce: Promise<string> | null = null

/** The release running on the box, beside the fault indicator, so a report of a fault says what it was on. */
function Version() {
  const [version, setVersion] = useState<string | null>(null)
  useEffect(() => {
    versionOnce ??= call(client.GET('/api/v1/system')).then((system) => system.anvil_version)
    versionOnce.then(setVersion, () => {
      versionOnce = null
    })
  }, [])
  if (version === null) return null
  return (
    <span
      className="hidden px-1 font-mono text-xs text-muted min-[1000px]:inline"
      title="The anvil release on this box"
    >
      v{version}
    </span>
  )
}

function ConnectionChip() {
  const connected = useConnected()
  return (
    <span className={chip} title={connected ? 'The page is connected to the box' : 'Reconnecting to the box…'}>
      {connected ? <Wifi className="size-4" /> : <WifiOff className="size-4 text-bad" />}
      <span className="hidden sm:inline">{connected ? 'Connected' : 'Disconnected'}</span>
    </span>
  )
}

/**
 * The bar on top of the pages beside the command center: back to it on the left with the page's own controls, the
 * robot on the right.
 */
export function Header({ title, children }: { title: string; children?: ReactNode }) {
  const clock = useClock()
  return (
    // Wraps on a phone, so the e-stop at its end stays on screen.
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
        <RecordingIndicator />
        <PhaseChip />
        <ConnectionChip />
        <span className="hidden px-1 font-mono text-sm text-muted sm:inline">{clock}</span>
        <GlobalControls />
      </div>
    </header>
  )
}
