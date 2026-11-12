import { Crosshair, Hand, LoaderCircle, Pause, Play, Square } from 'lucide-react'
import { useEffect, useState } from 'react'

import { call, client, type Schemas } from '@/api/client'
import { useRobot } from '@/api/robot'
import { savedWorkcell, type WorkcellWire } from '@/api/workcell'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Card, CardLabel } from '@/components/ui/Card'
import { Dialog, DialogClose, DialogContent } from '@/components/ui/Dialog'
import { Switch } from '@/components/ui/Switch'
import { useAction } from '@/lib/useAction'
import { cn } from '@/lib/utils'
import { armLabel } from '@/pages/robot-info/data'

import { useZeroing } from './useZeroing'

type Status = Schemas['ZeroingStatus']
type Mode = 'zero' | 'sweep' | 'auto'
type Kind = Schemas['ZeroInPlace']['kind']

const MODES: { id: Mode; label: string; description: string }[] = [
  {
    id: 'zero',
    label: 'Set zero',
    description: 'Every joint zeroed where it stands, or put back to its factory zero. Moves nothing.',
  },
  {
    id: 'sweep',
    label: 'Zero limit',
    description: 'Sweep each joint to both its stops by hand; each is then trimmed onto its zero under power.',
  },
  {
    id: 'auto',
    label: 'Auto zero',
    description:
      'Parked at rest, the arm drives itself into every hard stop, under power, for about four minutes, whatever its zero reads.',
  },
]

const KINDS: { id: Kind; label: string }[] = [
  { id: 'working', label: 'Where it stands' },
  { id: 'restore', label: 'Back to the factory zero' },
]

export type Outcome = Record<string, unknown> & { motor?: string }

/** What one joint's zeroing came to, in a line: a commit's report nests it under `outcome` or `zeroed`. */
function outcomeLine(outcome: Outcome): string {
  const nested = [outcome.outcome, outcome.zeroed].find((value) => typeof value === 'object' && value !== null)
  const inner = (nested ?? outcome) as Outcome
  const blocker = inner.blocker as { blocker?: string } | undefined
  return [inner.outcome, inner.error ?? inner.warning ?? blocker?.blocker].filter(Boolean).map(String).join(' · ')
}

interface Readiness {
  coverage_percent: number
  error_deg: number
  blocker: { blocker: 'short_sweep' | 'over_sweep' | 'too_far'; value: number } | null
}

interface SweptJoint {
  motor: string
  reading: {
    ok?: { current_deg: number; min_deg: number | null; max_deg: number | null; readiness: Readiness | null }
    error?: string
  }
}

function blockerText(readiness: Readiness | null): string {
  if (readiness === null) return 'not moved yet'
  const { blocker } = readiness
  if (blocker === null) return 'ready'
  if (blocker.blocker === 'short_sweep') return `${blocker.value.toFixed(0)}% of its range swept`
  if (blocker.blocker === 'over_sweep') return `swept ${blocker.value.toFixed(0)}% of its range: check its limits`
  return `${blocker.value.toFixed(1)}° from zero: move it closer`
}

/** A reading with its sign, `+12.3°`. */
const signedDeg = (deg: number) => `${deg >= 0 ? '+' : ''}${deg.toFixed(1)}°`

interface AutoProgress {
  phase: 'ready' | 'running' | 'finished' | 'held' | 'released'
  why?: string
  step: number
  steps: number
  parked: { motor: string; deg: number }[]
  found: { motor: string; end: string; stop_deg: number; zero_deg: number }[]
}

const field = 'flex flex-col gap-1.5 text-sm font-semibold'
const select =
  'h-11 rounded-sm border border-line-strong bg-card px-3 text-base font-normal outline-none focus:border-ink disabled:opacity-50'

/**
 * Zeroing an arm of the saved workcell: in place, by a hand sweep, or by the automatic run. The runs are the library's
 * and the backend holds them; this starts one, shows how it goes, and commits or lets it go.
 */
export function Zeroing() {
  const robot = useRobot()
  const { status, error, reload } = useZeroing()
  const action = useAction()
  const [wire, setWire] = useState<WorkcellWire | null>(null)
  const [arm, setArm] = useState<string>('')
  const [mode, setMode] = useState<Mode>('zero')
  const [motors, setMotors] = useState('')
  const [allowMissing, setAllowMissing] = useState(false)
  const [kind, setKind] = useState<Kind>('working')
  const [zeroed, setZeroed] = useState<{ kind: Kind; outcomes: Outcome[] } | null>(null)
  const [confirming, setConfirming] = useState<'zero' | 'start' | null>(null)
  const [loadError, setLoadError] = useState<unknown>(null)

  useEffect(() => {
    savedWorkcell().then((saved) => {
      setWire(saved)
      setArm((chosen) => chosen || saved?.robot.arms[0]?.name || '')
    }, setLoadError)
  }, [])

  const run = status?.run ?? null
  const busy = action.pending !== null
  const down = robot?.phase === 'down'
  const arms = wire?.robot.arms ?? []
  // What the backend refuses whatever is confirmed, said before anything is: the automatic run moves an arm as if it
  // stood upright.
  const mounts = (wire?.robot.mounts ?? []) as { roll_rad: number; pitch_rad: number }[]
  const tilted = mounts.some((mount) => mount.roll_rad !== 0 || mount.pitch_rad !== 0)
  const startable = down && arm !== '' && !busy

  const post = (name: string, request: () => Promise<unknown>) =>
    action.run(name, async () => {
      await request()
      reload()
    })

  const zeroInPlace = () =>
    action.run('zero', async () => {
      const outcomes = (await call(client.POST('/api/v1/zeroing/zero', { body: { arm, kind } }))) as Outcome[]
      setZeroed({ kind, outcomes })
    })
  const begin = (which: 'sweep' | 'auto') =>
    post(which, () => {
      const only = motors
        .split(',')
        .map((motor) => motor.trim().toUpperCase())
        .filter(Boolean)
      const body = { arm, run: which, motors: only.length > 0 ? only : null, allow_missing: allowMissing }
      return call(client.POST('/api/v1/zeroing', { body }))
    })
  const commit = (motor: string | null = null) =>
    post(motor ?? 'commit', () => call(client.POST('/api/v1/zeroing/commit', { body: { motor } })))
  const abort = () => post('abort', () => call(client.DELETE('/api/v1/zeroing')))

  return (
    <Card className="gap-4 p-5" data-testid="zeroing">
      <div className="flex flex-col gap-0.5">
        <CardLabel>Zeroing</CardLabel>
        <span className="text-sm text-muted">
          Where each joint of an arm reads zero, written to its motors&apos; flash. The robot stays inactive while it
          runs.
        </span>
      </div>

      {run === null && (
        <>
          <div className="flex flex-wrap gap-4">
            <label className={field}>
              Arm
              <select className={select} value={arm} onChange={(event) => setArm(event.target.value)}>
                {arms.map((option) => (
                  <option key={option.name} value={option.name}>
                    {armLabel(wire, option.name)} ({option.bus})
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {MODES.map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={mode === option.id}
                onClick={() => setMode(option.id)}
                className={cn(
                  'flex cursor-pointer flex-col gap-1 rounded-md border-2 px-4 py-3 text-left',
                  mode === option.id ? 'border-ink bg-card' : 'border-surface bg-surface hover:border-line-strong'
                )}
              >
                <span className="font-semibold">{option.label}</span>
                <span className="text-[13px] text-muted">{option.description}</span>
              </button>
            ))}
          </div>
          {!down && <p className="text-sm text-warn">Deactivate the robot first: zeroing needs the arm&apos;s bus.</p>}
          {mode === 'auto' && tilted && (
            <p className="text-sm text-warn">
              The workcell stands its unit tilted, and the automatic run moves an arm as if upright: zero it with the
              hand sweep, or automatically while it stands upright.
            </p>
          )}
          {mode === 'zero' && (
            <div className="flex flex-wrap items-end gap-3">
              <label className={field}>
                Zero
                <select className={select} value={kind} onChange={(event) => setKind(event.target.value as Kind)}>
                  {KINDS.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <Button variant="dark" disabled={!startable} onClick={() => setConfirming('zero')}>
                {action.pending === 'zero' ? <LoaderCircle className="animate-spin" /> : <Crosshair />}
                {kind === 'restore' ? "Restore every joint's factory zero" : 'Zero every joint where it stands'}
              </Button>
            </div>
          )}
          {mode === 'sweep' && (
            <div className="flex flex-wrap items-end gap-3">
              <label className={field}>
                Only these joints
                <input
                  className={select}
                  placeholder="every joint, or J1,J2"
                  value={motors}
                  onChange={(event) => setMotors(event.target.value)}
                />
              </label>
              <label className="flex h-11 items-center gap-2 text-sm">
                <Switch checked={allowMissing} onCheckedChange={setAllowMissing} />
                Go on without a joint that does not answer
              </label>
              <Button variant="dark" disabled={!startable} onClick={() => void begin('sweep')}>
                {action.pending === 'sweep' ? <LoaderCircle className="animate-spin" /> : <Hand />}
                Hold it passive and start the sweep
              </Button>
            </div>
          )}
          {mode === 'auto' && (
            <Button
              variant="dark"
              className="self-start"
              disabled={!startable || tilted}
              onClick={() => void begin('auto')}
            >
              {action.pending === 'auto' ? <LoaderCircle className="animate-spin" /> : <Crosshair />}
              Connect to the arm
            </Button>
          )}
        </>
      )}

      {run === 'sweep' && status && (
        <Sweep
          status={status}
          label={armLabel(wire, status.arm ?? '')}
          busy={busy}
          pending={action.pending}
          onCommit={commit}
          onAbort={abort}
        />
      )}
      {run === 'auto' && status && (
        <Auto
          status={status}
          label={armLabel(wire, status.arm ?? '')}
          busy={busy}
          onStart={() => setConfirming('start')}
          onHold={() => void post('hold', () => call(client.POST('/api/v1/zeroing/hold')))}
          onCommit={() => void commit()}
          onAbort={() => void abort()}
        />
      )}

      {zeroed !== null && run === null && (
        <Outcomes
          title={zeroed.kind === 'restore' ? 'Factory zero restored' : 'Zeroed in place'}
          outcomes={zeroed.outcomes}
        />
      )}
      {Array.isArray(status?.result) && <Outcomes title="Last commit" outcomes={status.result as Outcome[]} />}
      {status?.error && <p className="text-sm text-bad-ink">Reading the run stopped: {status.error}</p>}
      <ErrorNote error={action.error ?? error ?? loadError} />

      <Dialog open={confirming !== null} onOpenChange={(open) => !open && setConfirming(null)}>
        {confirming === 'zero' && (
          <DialogContent
            title={
              kind === 'restore'
                ? `Restore ${armLabel(wire, arm)}'s factory zero?`
                : `Zero ${armLabel(wire, arm)} where it stands?`
            }
            description={
              kind === 'restore'
                ? "Every joint that answers goes back to the factory zero Anvil set on it, undoing any zero set since, and that is saved to its motor's flash. Nothing moves."
                : "Every joint that answers is zeroed where it is now and saved to its motor's flash. Its factory zero is kept, to go back to. Nothing moves."
            }
            className="max-w-120"
          >
            <ConfirmActions
              label={kind === 'restore' ? 'Restore it' : 'Zero it'}
              onConfirm={() => {
                setConfirming(null)
                void zeroInPlace()
              }}
            />
          </DialogContent>
        )}
        {confirming === 'start' && (
          <DialogContent
            title="Start the automatic run?"
            description="The arm must be parked at rest: the run measures every stop from where it reads now. It then drives itself into every hard stop, under power, for about four minutes. Clear its reach and stay by it."
            className="max-w-120"
          >
            <ConfirmActions
              label="Start, the arm moves"
              danger
              onConfirm={() => {
                setConfirming(null)
                void post('start', () => call(client.POST('/api/v1/zeroing/start')))
              }}
            />
          </DialogContent>
        )}
      </Dialog>
    </Card>
  )
}

export function ConfirmActions({
  label,
  danger,
  onConfirm,
}: {
  label: string
  danger?: boolean
  onConfirm: () => void
}) {
  return (
    <div className="flex justify-end gap-2.5">
      <DialogClose asChild>
        <Button variant="quiet">Cancel</Button>
      </DialogClose>
      <Button variant={danger ? 'danger' : 'dark'} onClick={onConfirm}>
        {label}
      </Button>
    </div>
  )
}

export function Sweep({
  status,
  label,
  busy,
  pending,
  onCommit,
  onAbort,
}: {
  status: Status
  label: string
  busy: boolean
  pending: string | null
  onCommit: (motor?: string | null) => void
  onAbort: () => void
}) {
  const joints = (status.progress ?? []) as SweptJoint[]
  const unarmed = (status.armed ?? []).filter((joint) => (joint.armed as { error?: string } | null)?.error)
  const ready = joints.filter((joint) => joint.reading.ok?.readiness?.blocker === null)
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[15px]">
        <b>{label}</b> is passive on <span className="font-mono">{status.interface}</span>: move each joint to both of
        its stops by hand. A joint reads ready once it has seen its whole range.
      </p>
      {unarmed.map((joint) => (
        <p key={String(joint.motor)} className="text-sm text-bad-ink">
          {String(joint.motor)} did not arm passive: {String((joint.armed as { error: string }).error)}
        </p>
      ))}
      <div className="flex flex-col divide-y divide-line rounded-md border border-line">
        {joints.map((joint) => {
          const read = joint.reading.ok
          const isReady = read?.readiness?.blocker === null
          return (
            <div key={joint.motor} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2">
              <span className="w-10 font-semibold">{joint.motor}</span>
              <span className="w-20 font-mono text-sm">{read ? signedDeg(read.current_deg) : '—'}</span>
              <span className="w-36 font-mono text-[13px] text-muted">
                {read?.min_deg != null && read.max_deg != null
                  ? `${read.min_deg.toFixed(0)}° … ${read.max_deg.toFixed(0)}°`
                  : '—'}
              </span>
              <span className={cn('min-w-48 flex-1 text-sm', isReady ? 'text-ok-ink' : 'text-muted')}>
                {read ? blockerText(read.readiness) : `unread: ${joint.reading.error}`}
              </span>
              <Button variant="quiet" size="sm" disabled={!isReady || busy} onClick={() => onCommit(joint.motor)}>
                {pending === joint.motor ? <LoaderCircle className="size-4 animate-spin" /> : null}
                Zero
              </Button>
            </div>
          )
        })}
      </div>
      <div className="flex flex-wrap justify-end gap-2.5">
        <Button variant="quiet" disabled={busy} onClick={onAbort}>
          <Square className="size-4" />
          Stop, zero nothing more
        </Button>
        <Button variant="dark" disabled={ready.length === 0 || busy} onClick={() => onCommit(null)}>
          {pending === 'commit' ? <LoaderCircle className="animate-spin" /> : <Crosshair />}
          Zero every ready joint ({ready.length})
        </Button>
      </div>
    </div>
  )
}

export function Auto({
  status,
  label,
  busy,
  onStart,
  onHold,
  onCommit,
  onAbort,
}: {
  status: Status
  label: string
  busy: boolean
  onStart: () => void
  onHold: () => void
  onCommit: () => void
  onAbort: () => void
}) {
  const progress = status.progress as AutoProgress | null
  const phase = progress?.phase ?? 'ready'
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[15px]">
        Connected to <b>{label}</b> on <span className="font-mono">{status.interface}</span>. Parked at rest it reads{' '}
        <span className="font-mono">
          {progress?.parked.map((joint) => `${joint.motor} ${signedDeg(joint.deg)}`).join(', ') ?? '…'}
        </span>
        : the run takes that as each joint&apos;s zero until it finds its stops, so park the arm before starting,
        whatever it reads.
        {status.gripper_left_out && ` ${status.gripper_left_out}; the arm is zeroed without it.`}
      </p>
      {progress && (
        <div className="flex flex-col gap-2">
          <span className="text-sm font-semibold">
            {phase === 'running' && `Step ${progress.step} of ${progress.steps}`}
            {phase === 'finished' && 'Finished: at rest, ready to zero'}
            {phase === 'held' && `Holding where it stopped: ${progress.why ?? ''}`}
            {phase === 'released' && 'Let go'}
          </span>
          <div className="h-2 overflow-hidden rounded-full bg-surface">
            <div
              className="h-full bg-ink transition-[width]"
              style={{ width: `${progress.steps > 0 ? (100 * progress.step) / progress.steps : 0}%` }}
            />
          </div>
          {progress.found.map((stop) => (
            <span key={`${stop.motor}:${stop.end}`} className="font-mono text-[13px] text-muted">
              {stop.motor} {stop.end}: stop at {stop.stop_deg.toFixed(2)}°, zero {stop.zero_deg.toFixed(2)}°
            </span>
          ))}
        </div>
      )}
      <div className="flex flex-wrap justify-end gap-2.5">
        {phase === 'ready' && !status.polling && (
          <>
            <Button variant="quiet" disabled={busy} onClick={onAbort}>
              Cancel
            </Button>
            <Button variant="danger" disabled={busy} onClick={onStart}>
              <Play className="size-4" />
              Start
            </Button>
          </>
        )}
        {phase === 'running' && (
          <Button variant="dark" disabled={busy} onClick={onHold}>
            <Pause className="size-4" />
            Hold where it is
          </Button>
        )}
        {phase === 'finished' && (
          <Button variant="dark" disabled={busy} onClick={onCommit}>
            <Crosshair className="size-4" />
            Zero it
          </Button>
        )}
        {/* Stopping a run under way is Hold: letting go of an arm the run carries drops it. */}
        {(phase === 'held' || phase === 'finished' || status.error) && (
          <Button variant="quiet" disabled={busy} onClick={onAbort} title="The arm falls under gravity: support it">
            <Square className="size-4" />
            Let go (support the arm first)
          </Button>
        )}
      </div>
    </div>
  )
}

export function Outcomes({ title, outcomes }: { title: string; outcomes: Outcome[] }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-sm font-semibold">{title}</span>
      {outcomes.map((outcome, index) => (
        <span key={`${outcome.motor ?? index}`} className="font-mono text-[13px]">
          {outcome.motor ?? `#${index + 1}`}: {outcomeLine(outcome)}
        </span>
      ))}
    </div>
  )
}
