import { Check, Flame, Pause, Play, Square, TriangleAlert } from 'lucide-react'
import { useCallback, useState, type ReactNode } from 'react'

import { call, client, type Schemas } from '@/api/client'
import { useRobot } from '@/api/robot'
import { Clip } from '@/components/Clip'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Dialog, DialogClose, DialogContent } from '@/components/ui/Dialog'
import { Spinner } from '@/components/ui/Spinner'
import { Switch } from '@/components/ui/Switch'
import { useHealth } from '@/health/context'
import { clockText } from '@/pages/control/time'
import { useAction } from '@/lib/useAction'
import { usePoll } from '@/lib/usePoll'
import { cn } from '@/lib/utils'

const readBurnIn = () => call(client.GET('/api/v1/burn-in'))
type Status = Awaited<ReturnType<typeof readBurnIn>>
type Start = Schemas['BurnInStart']

// How often the run is read while one is going, and while none is.
const RUNNING_PERIOD_MS = 500
const IDLE_PERIOD_MS = 2000
// How long Activate may take to bring the robot up before the start gives up on it.
const UP_TIMEOUT_MS = 30_000
const POLL_MS = 250

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))

/** The burn-in's status, read again at the pace the run needs. */
function useBurnIn(): { status: Status | undefined; error: unknown; reload: () => void } {
  const [status, setStatus] = useState<Status | undefined>(undefined)
  const [error, setError] = useState<unknown>(null)
  const reload = useCallback(() => {
    readBurnIn().then(
      (read) => {
        setStatus(read)
        setError(null)
      },
      (refused: unknown) => setError(refused)
    )
  }, [])
  const running = status?.running === true
  usePoll(reload, running ? RUNNING_PERIOD_MS : IDLE_PERIOD_MS)
  return { status, error, reload }
}

/** The robot up, from down, without the home Activate plays: a burn-in starts and ends at rest. */
async function upAtRest(): Promise<void> {
  const robot = await call(client.GET('/api/v1/robot'))
  if (robot.phase === 'up') return
  if (robot.phase !== 'down') throw new Error(`the robot is ${robot.phase}; let it finish, or deactivate it, first`)
  await call(client.POST('/api/v1/robot'))
  const deadline = Date.now() + UP_TIMEOUT_MS
  while ((await call(client.GET('/api/v1/robot'))).phase !== 'up') {
    if (Date.now() > deadline) throw new Error('the robot did not come up')
    await sleep(POLL_MS)
  }
}

function span(range: number[] | null | undefined): string {
  const [low, high] = range ?? []
  return low === undefined || high === undefined ? '—' : `${low.toFixed(1)}° … ${high.toFixed(1)}°`
}

type Length = 'pass' | 'ten' | 'hour' | 'forever'
const LENGTHS: { id: Length; label: string; cycles: number | null; duration_s: number | null }[] = [
  { id: 'pass', label: 'One pass', cycles: 1, duration_s: null },
  { id: 'ten', label: '10 minutes', cycles: null, duration_s: 600 },
  { id: 'hour', label: '1 hour', cycles: null, duration_s: 3600 },
  { id: 'forever', label: 'Until I stop it', cycles: null, duration_s: null },
]
// Joint speeds, degrees a second: the backend takes up to 60.
const SPEEDS = [
  { dps: 15, label: 'Gentle' },
  { dps: 30, label: 'Normal' },
  { dps: 60, label: 'Brisk' },
]
const MOUNT_LABELS: Record<string, string> = { table: 'At a table', stand: 'On a stand' }

/**
 * Burn-in: every joint through its whole range, over and over, to shake out loose cables and connectors before real
 * work, shown first by a clip of the robot doing it. Two choices start it, how long and how fast, with the rest folded
 * under More; while it runs, how far it is and what it found; after, whether it passed, with each joint's numbers and
 * the log under that. The run is the backend's; this starts it, pauses and stops it, and reads it back.
 */
export function BurnIn() {
  const robot = useRobot()
  const { glance } = useHealth()
  const { status, error, reload } = useBurnIn()
  const action = useAction()
  const [length, setLength] = useState<Length>('pass')
  const [speed, setSpeed] = useState(30)
  const [mount, setMount] = useState<'table' | 'stand'>('table')
  const [maxError, setMaxError] = useState('10')
  const [gripperMaxError, setGripperMaxError] = useState('30')
  const [freezeOnFault, setFreezeOnFault] = useState(false)
  const [freezeOnError, setFreezeOnError] = useState(false)
  const [confirming, setConfirming] = useState(false)

  const running = status?.running === true
  const busy = action.pending !== null
  const mounts = (status?.mounts ?? []) as ('table' | 'stand')[]
  const phase = robot?.phase
  const startable = !running && (phase === 'up' || phase === 'down')
  const chosen = LENGTHS.find((option) => option.id === length)!

  const start = () =>
    action.run('start', async () => {
      const body: Start = {
        mount: mounts.length > 0 ? mount : null,
        start_pose: 0,
        cycles: chosen.cycles,
        duration_s: chosen.duration_s,
        joint_speed_dps: speed,
        max_error_deg: Number(maxError),
        gripper_max_error_deg: Number(gripperMaxError),
        freeze_on_fault: freezeOnFault,
        freeze_on_error: freezeOnError,
      }
      await upAtRest()
      await call(client.POST('/api/v1/burn-in', { body }))
      reload()
    })
  const ask = (what: 'pause' | 'resume' | 'stop') =>
    action.run(what, async () => {
      if (what === 'stop') await call(client.DELETE('/api/v1/burn-in'))
      else await call(client.POST(what === 'pause' ? '/api/v1/burn-in/pause' : '/api/v1/burn-in/resume'))
      reload()
    })

  return (
    <div className="flex flex-col gap-4" data-testid="burn-in">
      {!running && (
        <Card className="gap-5">
          <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <Clip wire={glance.saved} kind="burn-in" label="What a burn-in does: the robot through its whole range" />
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-1">
                <h2 className="text-xl font-semibold">Burn-in</h2>
                <p className="text-sm leading-5 text-muted">
                  Runs every joint through its whole range, over and over, as in the clip, to shake out a loose cable or
                  connector before it fails you mid-task. Clear everything the arms sweep through.
                </p>
              </div>
              <Choice label="How long">
                {LENGTHS.map((option) => (
                  <Pick key={option.id} on={option.id === length} onClick={() => setLength(option.id)}>
                    {option.label}
                  </Pick>
                ))}
              </Choice>
              <Choice label="Speed">
                {SPEEDS.map((option) => (
                  <Pick key={option.dps} on={option.dps === speed} onClick={() => setSpeed(option.dps)}>
                    {option.label}
                  </Pick>
                ))}
              </Choice>
              {mounts.length > 0 && (
                <Choice label="Mounted">
                  {mounts.map((option) => (
                    <Pick key={option} on={option === mount} onClick={() => setMount(option)}>
                      {MOUNT_LABELS[option] ?? option}
                    </Pick>
                  ))}
                </Choice>
              )}
              <div className="flex flex-wrap items-center gap-3">
                <Button variant="primary" disabled={busy || !startable} onClick={() => setConfirming(true)}>
                  {action.pending === 'start' ? <Spinner /> : <Flame className="size-4" />}
                  Start burn-in
                </Button>
                {!startable && phase !== undefined && (
                  <span className="text-sm text-muted">
                    The robot is {phase}: let it finish, or deactivate it, first.
                  </span>
                )}
              </div>
            </div>
          </div>
          <details className="group">
            <summary className="w-fit cursor-pointer text-sm font-semibold text-muted hover:text-ink">More</summary>
            <div className="flex flex-col gap-3 pt-3">
              <label className="flex flex-wrap items-center gap-3 text-sm">
                Count a joint off target past
                <input
                  className="h-11 w-20 rounded-sm border border-line-strong bg-card px-3 text-right outline-none focus:border-ink"
                  type="number"
                  min={1}
                  value={maxError}
                  onChange={(event) => setMaxError(event.target.value)}
                />
                °
              </label>
              <label className="flex flex-wrap items-center gap-3 text-sm">
                Count a gripper off target past
                <input
                  className="h-11 w-20 rounded-sm border border-line-strong bg-card px-3 text-right outline-none focus:border-ink"
                  type="number"
                  min={1}
                  value={gripperMaxError}
                  onChange={(event) => setGripperMaxError(event.target.value)}
                />
                °
              </label>
              <Toggle checked={freezeOnFault} onChange={setFreezeOnFault}>
                Freeze the arms when a drive goes down
              </Toggle>
              <Toggle checked={freezeOnError} onChange={setFreezeOnError}>
                Freeze the arms when a joint is off target
              </Toggle>
            </div>
          </details>
        </Card>
      )}

      {running && status && (
        <Card className="gap-4">
          <div className="grid grid-cols-1 items-center gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <Clip wire={glance.saved} kind="burn-in" label="What the burn-in does" />
            <div className="flex flex-col gap-3">
              <h2 className="text-xl font-semibold">
                {status.mode === 'paused'
                  ? 'Burn-in paused'
                  : status.mode === 'frozen'
                    ? 'Frozen where the fault was'
                    : 'Burning in…'}
              </h2>
              <div className="flex flex-col gap-1.5">
                <div className="h-3 overflow-hidden rounded-full bg-surface">
                  <div
                    className="h-full bg-ink transition-[width]"
                    style={{
                      width: `${status.pose !== null && status.poses ? (100 * (status.pose + 1)) / status.poses : 0}%`,
                    }}
                  />
                </div>
                <span className="text-[13px] text-muted">
                  Pose {status.pose === null ? '—' : status.pose + 1} of {status.poses ?? '—'} · pass{' '}
                  {status.cycle ?? '—'} · {clockText(status.run_s)} running
                </span>
              </div>
              <FaultLine status={status} />
              <div className="flex flex-wrap gap-2">
                {status.mode === 'running' ? (
                  <Button variant="quiet" size="sm" disabled={busy} onClick={() => void ask('pause')}>
                    <Pause className="size-4" />
                    Pause
                  </Button>
                ) : (
                  <Button variant="quiet" size="sm" disabled={busy} onClick={() => void ask('resume')}>
                    <Play className="size-4" />
                    Resume
                  </Button>
                )}
                <Button variant="dark" size="sm" disabled={busy} onClick={() => void ask('stop')}>
                  <Square className="size-4 fill-current" />
                  Stop, back to rest
                </Button>
              </div>
            </div>
          </div>
        </Card>
      )}

      {!running && status?.sequence && (
        <Card
          className={cn(
            'flex-row items-center gap-3 border-2',
            status.faults === 0 && !status.error ? 'border-ok-line bg-ok-bg' : 'border-warn/40 bg-warn-bg'
          )}
        >
          {status.faults === 0 && !status.error ? (
            <Check className="size-6 shrink-0 text-ok-ink" />
          ) : (
            <TriangleAlert className="size-6 shrink-0 text-warn" />
          )}
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="text-[15px] font-semibold">
              {status.faults === 0 && !status.error
                ? `Last burn-in passed: ${status.poses_done} poses in ${clockText(status.run_s)}, no faults`
                : `Last burn-in: ${status.faults} fault${status.faults === 1 ? '' : 's'} in ${status.poses_done} poses`}
            </span>
            {status.first_fault && <span className="truncate text-sm">First: {status.first_fault}</span>}
          </div>
        </Card>
      )}

      <ErrorNote error={action.error ?? error} />
      {status?.error && <ErrorNote error={new Error(status.error)} />}

      {status && status.actuators.length > 0 && (
        <details className="rounded-lg bg-card px-5 py-3.5" open={running}>
          <summary className="cursor-pointer text-sm font-semibold text-muted hover:text-ink">Each joint</summary>
          <div className="mt-3 overflow-x-auto rounded-[12px] border border-line text-sm">
            <div className="grid min-w-160 grid-cols-[1.4fr_repeat(5,minmax(0,1fr))] bg-surface px-3 py-2 text-[13px] font-semibold text-muted">
              <span>Joint</span>
              <span>Peak error</span>
              <span>Reached</span>
              <span>Asked</span>
              <span>Drive</span>
              <span>Winding</span>
            </div>
            {status.actuators.map((actuator) => (
              <div
                key={actuator.name}
                className="grid min-h-9 min-w-160 grid-cols-[1.4fr_repeat(5,minmax(0,1fr))] items-center border-t border-line px-3"
              >
                <span className="font-semibold">{actuator.name}</span>
                <span className="font-mono">{actuator.peak_error_deg.toFixed(2)}°</span>
                <span className="font-mono">{span(actuator.reached_deg)}</span>
                <span className="font-mono">{actuator.asked_deg ? span(actuator.asked_deg) : 'open/closed'}</span>
                {/* The sim's motors do not heat. */}
                <span className="font-mono">{robot?.sim ? '—' : `${actuator.peak_mos_c} °C`}</span>
                <span className="font-mono">{robot?.sim ? '—' : `${actuator.peak_rotor_c} °C`}</span>
              </div>
            ))}
          </div>
        </details>
      )}

      {status && status.lines.length > 0 && (
        <details className="rounded-lg bg-card px-5 py-3.5">
          <summary className="cursor-pointer text-sm font-semibold text-muted hover:text-ink">Log</summary>
          <pre className="mt-3 max-h-72 overflow-auto rounded-[12px] bg-ink px-3.5 py-3 font-mono text-xs leading-[19px] whitespace-pre-wrap text-[#d6d6d2]">
            {[...status.lines].reverse().map((line, index) => (
              <span
                // Newest first; a line can repeat word for word, so its place from the oldest is its key.
                key={`${status.lines.length - index}`}
                className={cn(
                  'block',
                  (line.includes('DRIVE DOWN') || line.includes('FROZEN')) && 'text-[#ff8a80]',
                  line.includes('OFF TARGET') && 'text-[#ffd27a]'
                )}
              >
                {line}
              </span>
            ))}
          </pre>
        </details>
      )}

      <Dialog open={confirming} onOpenChange={setConfirming}>
        {confirming && (
          <DialogContent
            title="Start the burn-in?"
            description="The arms move through their whole travel, as in the clip. Clear everything within reach, and keep a hand near the E-stop."
            className="max-w-120"
          >
            <p className="text-[15px] text-ink-2">
              The robot comes up without homing if it is down, and goes back to rest first if it is homed. Home it after
              to drive it again.
            </p>
            <div className="flex justify-end gap-2.5">
              <DialogClose asChild>
                <Button variant="quiet">Cancel</Button>
              </DialogClose>
              <Button
                variant="primary"
                onClick={() => {
                  setConfirming(false)
                  void start()
                }}
              >
                <Flame className="size-4" />
                Start
              </Button>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </div>
  )
}

/** Faults so far, green while there are none. */
function FaultLine({ status }: { status: Status }) {
  if (status.faults === 0) return <span className="text-sm font-semibold text-ok-ink">No faults so far</span>
  return (
    <span className="truncate text-sm font-semibold text-bad-ink" title={status.first_fault ?? undefined}>
      {status.faults} fault{status.faults === 1 ? '' : 's'}
      {status.freezes > 0 && `, ${status.freezes} freeze${status.freezes === 1 ? '' : 's'}`}
      {status.first_fault && `: first, ${status.first_fault}`}
    </span>
  )
}

function Choice({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-semibold">{label}</span>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={label}>
        {children}
      </div>
    </div>
  )
}

function Pick({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      onClick={onClick}
      className={cn(
        'flex h-11 cursor-pointer items-center rounded-sm px-3.5 text-sm font-semibold',
        on ? 'bg-ink text-white' : 'bg-surface text-ink hover:bg-surface-2'
      )}
    >
      {children}
    </button>
  )
}

function Toggle({
  checked,
  onChange,
  children,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  children: ReactNode
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
      <Switch checked={checked} onCheckedChange={onChange} />
      {children}
    </label>
  )
}
