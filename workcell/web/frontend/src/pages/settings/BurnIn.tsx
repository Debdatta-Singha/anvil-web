import { Flame, Pause, Play, Square } from 'lucide-react'
import { useCallback, useState, type ReactNode } from 'react'

import { call, client, type Schemas } from '@/api/client'
import { useRobot } from '@/api/robot'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Card, CardLabel } from '@/components/ui/Card'
import { Dialog, DialogClose, DialogContent } from '@/components/ui/Dialog'
import { Spinner } from '@/components/ui/Spinner'
import { Switch } from '@/components/ui/Switch'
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

function minutes(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds))
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

function span(range: number[] | null | undefined): string {
  const [low, high] = range ?? []
  return low === undefined || high === undefined ? '—' : `${low.toFixed(1)}° … ${high.toFixed(1)}°`
}

const field = 'flex flex-col gap-1.5 text-sm font-semibold'
const input =
  'h-11 rounded-sm border border-line-strong bg-card px-3 text-base font-normal outline-none focus:border-ink disabled:opacity-50'

/**
 * Burn-in: every joint to its limits and through combined poses, over and over, the faults and tracking errors said
 * with the pose and joint as the run goes on. The run is the backend's; this starts it, pauses and stops it, and reads
 * it back.
 */
export function BurnIn() {
  const robot = useRobot()
  const { status, error, reload } = useBurnIn()
  const action = useAction()
  const [mount, setMount] = useState<'table' | 'stand'>('table')
  const [stopAfter, setStopAfter] = useState<'cycles' | 'minutes' | 'never'>('cycles')
  const [cycles, setCycles] = useState('1')
  const [runMinutes, setRunMinutes] = useState('60')
  const [speed, setSpeed] = useState('30')
  const [maxError, setMaxError] = useState('10')
  const [freezeOnFault, setFreezeOnFault] = useState(false)
  const [freezeOnError, setFreezeOnError] = useState(false)
  const [confirming, setConfirming] = useState(false)

  const running = status?.running === true
  const busy = action.pending !== null
  const mounts = (status?.mounts ?? []) as ('table' | 'stand')[]
  const phase = robot?.phase
  const startable = !running && (phase === 'up' || phase === 'down')

  const start = () =>
    action.run('start', async () => {
      const body: Start = {
        mount: mounts.length > 0 ? mount : null,
        start_pose: 0,
        cycles: stopAfter === 'cycles' ? Number(cycles) : null,
        duration_s: stopAfter === 'minutes' ? Number(runMinutes) * 60 : null,
        joint_speed_dps: Number(speed),
        max_error_deg: Number(maxError),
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
    <Card className="gap-4 p-5" data-testid="burn-in">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <CardLabel>Burn-in</CardLabel>
          <span className="text-sm text-muted">
            Every joint to its limits and through combined poses, over and over, so a cable that snags or a connector
            that drops out shows itself. It starts and ends at rest: a homed robot is dehomed first.
          </span>
        </div>
        {running ? (
          <div className="flex gap-2">
            {status?.mode === 'running' ? (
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
        ) : (
          <Dialog open={confirming} onOpenChange={setConfirming}>
            <Button variant="primary" size="sm" disabled={busy || !startable} onClick={() => setConfirming(true)}>
              {action.pending === 'start' ? <Spinner /> : <Flame className="size-4" />}
              Start burn-in
            </Button>
            {confirming && (
              <DialogContent
                title="Start the burn-in?"
                description="The robot moves through the whole of its travel. Clear everything within reach, and keep a hand near the stop."
                className="max-w-120"
              >
                <p className="text-[15px] text-ink-2">
                  The driver is detached for the run. The robot is activated without homing if it is down, and dehomed
                  to rest first if it is homed.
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
        )}
      </div>

      {!running && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {mounts.length > 0 && (
            <label className={field}>
              Mount
              <select className={input} value={mount} onChange={(event) => setMount(event.target.value as 'table')}>
                {mounts.map((one) => (
                  <option key={one} value={one}>
                    {one === 'table' ? 'Table: stays above the table top' : 'Stand: reaches below the base'}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className={field}>
            Stop after
            <select
              className={input}
              value={stopAfter}
              onChange={(event) => setStopAfter(event.target.value as 'cycles')}
            >
              <option value="cycles">A number of cycles</option>
              <option value="minutes">A number of minutes</option>
              <option value="never">Run until stopped</option>
            </select>
          </label>
          {stopAfter === 'cycles' && (
            <label className={field}>
              Cycles
              <input
                className={input}
                type="number"
                min={1}
                value={cycles}
                onChange={(event) => setCycles(event.target.value)}
              />
            </label>
          )}
          {stopAfter === 'minutes' && (
            <label className={field}>
              Minutes running
              <input
                className={input}
                type="number"
                min={1}
                value={runMinutes}
                onChange={(event) => setRunMinutes(event.target.value)}
              />
            </label>
          )}
          <label className={field}>
            Joint speed, °/s
            <input
              className={input}
              type="number"
              min={1}
              value={speed}
              onChange={(event) => setSpeed(event.target.value)}
            />
          </label>
          <label className={field}>
            Off target past, °
            <input
              className={input}
              type="number"
              min={0.1}
              step={0.5}
              value={maxError}
              onChange={(event) => setMaxError(event.target.value)}
            />
          </label>
          <Toggle checked={freezeOnFault} onChange={setFreezeOnFault}>
            Freeze when a drive goes down
          </Toggle>
          <Toggle checked={freezeOnError} onChange={setFreezeOnError}>
            Freeze when a joint is off target
          </Toggle>
        </div>
      )}
      {!running && !startable && phase !== undefined && (
        <span className="text-sm text-muted">The robot is {phase}: let it finish, or deactivate it, first.</span>
      )}
      <ErrorNote error={action.error ?? error} />
      {status?.error && <ErrorNote error={new Error(status.error)} />}

      {status?.sequence && (
        <div className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-md bg-surface p-4 sm:grid-cols-4">
          <Fact label={running ? 'Running' : 'Last run'}>{running ? status.mode : status.sequence}</Fact>
          <Fact label="Pose">
            {status.pose === null ? '—' : `${status.pose + 1} of ${status.poses}`} · cycle {status.cycle ?? '—'}
          </Fact>
          <Fact label="Time running">{minutes(status.run_s)}</Fact>
          <Fact label="Poses done">{status.poses_done}</Fact>
          <Fact label="Faults" bad={status.faults > 0}>
            {status.faults}
          </Fact>
          <Fact label="Freezes" bad={status.freezes > 0}>
            {status.freezes}
          </Fact>
          <div className="col-span-2 flex min-w-0 flex-col gap-0.5">
            <span className="text-xs text-muted">First fault</span>
            <span className={cn('truncate text-sm', status.first_fault && 'font-semibold text-bad-ink')}>
              {status.first_fault ?? 'none'}
            </span>
          </div>
        </div>
      )}

      {status && status.actuators.length > 0 && (
        <div className="overflow-x-auto rounded-[12px] border border-line text-sm">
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
              <span className="font-mono">{actuator.peak_mos_c} °C</span>
              <span className="font-mono">{actuator.peak_rotor_c} °C</span>
            </div>
          ))}
        </div>
      )}

      {status && status.lines.length > 0 && (
        <pre className="max-h-72 overflow-auto rounded-[12px] bg-ink px-3.5 py-3 font-mono text-xs leading-[19px] whitespace-pre-wrap text-[#d6d6d2]">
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
      )}
    </Card>
  )
}

function Fact({ label, bad = false, children }: { label: string; bad?: boolean; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className="text-xs text-muted">{label}</span>
      <span className={cn('truncate font-mono text-[15px]', bad && 'font-semibold text-bad-ink')}>{children}</span>
    </div>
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
    <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-semibold sm:col-span-2">
      <Switch checked={checked} onCheckedChange={onChange} />
      {children}
    </label>
  )
}
