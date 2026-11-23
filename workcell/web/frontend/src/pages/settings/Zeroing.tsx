import { Check, Crosshair, Hand, Pause, Play, RotateCcw, Square, X } from 'lucide-react'
import { useCallback, useState, type ReactNode } from 'react'

import { call, client, type Schemas } from '@/api/client'
import { useRobot } from '@/api/robot'
import type { WorkcellWire } from '@/api/workcell'
import { Clip, type ClipKind } from '@/components/Clip'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Dialog, DialogClose, DialogContent } from '@/components/ui/Dialog'
import { Spinner } from '@/components/ui/Spinner'
import { Switch } from '@/components/ui/Switch'
import { useHealth } from '@/health/context'
import { useAction } from '@/lib/useAction'
import { cn } from '@/lib/utils'
import { armLabel, useLoaded } from '@/pages/robot-info/data'

import { useZeroing } from './useZeroing'

type Status = Schemas['ZeroingStatus']
type Method = 'auto' | 'sweep' | 'pose'

const METHODS: { id: Method; clip: ClipKind; title: string; about: string; recommended?: boolean }[] = [
  {
    id: 'auto',
    clip: 'zero-auto',
    title: 'Automatic',
    about: 'The arm finds its own stops. About 4 minutes, hands off.',
    recommended: true,
  },
  { id: 'sweep', clip: 'zero-sweep', title: 'By hand', about: 'You move each joint to both its stops.' },
  { id: 'pose', clip: 'zero-pose', title: 'Pose it', about: 'Hold the arm straight, as shown, and save that as zero.' },
]

export type Outcome = Record<string, unknown> & { joint?: string }

/**
 * Whether one joint's zeroing worked, and if not why. Zeroing in place reports `outcome` as a word; the automatic run's
 * commit nests it, `outcome: {outcome}`, and a sweep's under `zeroed: {outcome}`.
 */
function outcomeOf(report: Outcome): { ok: boolean; why: string } {
  const said = [report, report.outcome, report.zeroed].find(
    (candidate): candidate is Outcome =>
      typeof candidate === 'object' && candidate !== null && typeof (candidate as Outcome).outcome === 'string'
  )
  const word = String(said?.outcome ?? 'unread')
  const detail = said?.error ?? said?.reason ?? said?.warning
  return {
    ok: word === 'zeroed',
    why: [word.replaceAll('_', ' '), detail].filter(Boolean).map(String).join(': '),
  }
}

interface Readiness {
  coverage_percent: number
  error_deg: number
  blocker: { blocker: 'short_sweep' | 'over_sweep' | 'too_far'; value: number } | null
}

interface SweptJoint {
  joint: string
  reading: {
    ok?: { current_deg: number; min_deg: number | null; max_deg: number | null; readiness: Readiness | null }
    error?: string
  }
}

interface AutoProgress {
  phase: 'ready' | 'running' | 'finished' | 'held' | 'released'
  why?: string
  step: number
  steps: number
  parked: { joint: string; deg: number }[]
  found: { joint: string; end: string; stop_deg: number; zero_deg: number }[]
}

/** What still stands between a swept joint and its zero, in a few words. */
function sweepNote(readiness: Readiness | null): string {
  if (readiness === null) return 'Move it'
  const { blocker } = readiness
  if (blocker === null) return 'Ready'
  if (blocker.blocker === 'short_sweep') return 'Reach both stops'
  if (blocker.blocker === 'over_sweep') return 'Swept past its range: check its limits'
  return `${blocker.value.toFixed(0)}° from zero: bring it back`
}

/**
 * Zeroing an arm of the saved workcell, in three steps: which arm, which way, then the run itself, each way shown by a
 * clip of the robot doing it. The runs are the library's and the backend holds them; this starts one, shows how it
 * goes, and saves the zero or lets it go. Putting the factory zero back, and the options a run rarely needs, sit under
 * More.
 */
export function Zeroing() {
  const robot = useRobot()
  const { glance } = useHealth()
  const wire = glance.saved
  const { status, error, reload } = useZeroing()
  const action = useAction()
  const arms = wire?.robot.arms ?? []
  const [chosenArm, setArm] = useState<string | null>(null)
  const arm = chosenArm ?? arms[0]?.name ?? ''
  const [chosenMethod, setMethod] = useState<Method | null>(null)
  // The automatic run is the library's for some arms only: offered where it has a plan for this one.
  const description = arms.find((option) => option.name === arm)?.description
  const variant = description ? `${description.family}/v${description.version}` : null
  const loadPlan = useCallback(
    () => call(client.GET('/api/v1/zeroing/plan', { params: { query: { variant: variant ?? '' } } })),
    [variant]
  )
  const plan = useLoaded(variant === null ? null : loadPlan)
  const autoOffered = plan.value !== undefined
  const method = chosenMethod ?? (autoOffered || plan.error === null ? 'auto' : 'sweep')
  const [joints, setJoints] = useState('')
  const [allowMissing, setAllowMissing] = useState(false)
  const [results, setResults] = useState<{ title: string; outcomes: Outcome[] } | null>(null)
  const [confirming, setConfirming] = useState<'pose' | 'restore' | 'start' | null>(null)

  const run = status?.run ?? null
  const busy = action.pending !== null
  const down = robot?.phase === 'down'
  // The automatic run moves an arm as if it stood upright, and the backend refuses it for a unit that does not.
  const mounts = (wire?.robot.mounts ?? []) as { roll_rad: number; pitch_rad: number }[]
  const tilted = mounts.some((mount) => mount.roll_rad !== 0 || mount.pitch_rad !== 0)
  const label = armLabel(wire, arm)
  const why = !down
    ? 'Deactivate the robot first: zeroing needs the arm to itself.'
    : method === 'auto' && tilted
      ? 'This unit is mounted tilted, and the automatic run needs it upright: zero it by hand.'
      : null

  const post = (name: string, request: () => Promise<unknown>) =>
    action.run(name, async () => {
      setResults(null)
      await request()
      reload()
    })
  const zeroInPlace = (kind: 'working' | 'restore') =>
    action.run(kind, async () => {
      const outcomes = (await call(client.POST('/api/v1/zeroing/zero', { body: { arm, kind } }))) as Outcome[]
      setResults({ title: kind === 'restore' ? 'Factory zero put back' : 'Zero saved', outcomes })
    })
  const begin = (which: 'sweep' | 'auto') =>
    post(which, () => {
      const only = joints
        .split(',')
        .map((joint) => joint.trim())
        .filter(Boolean)
      const body = { arm, run: which, joints: only.length > 0 ? only : null, allow_missing: allowMissing }
      return call(client.POST('/api/v1/zeroing', { body }))
    })
  const commit = (joint: string | null = null) =>
    post(joint ?? 'commit', () => call(client.POST('/api/v1/zeroing/commit', { body: { joint } })))
  const abort = () => post('abort', () => call(client.DELETE('/api/v1/zeroing')))

  return (
    <div className="flex flex-col gap-4" data-testid="zeroing">
      <Card className="gap-1">
        <h2 className="text-xl font-semibold">Zeroing</h2>
        <p className="max-w-[90ch] text-sm leading-5 text-muted">
          Teaches each joint where its zero is, saved in its motor. Zero an arm after a motor is swapped, or when the
          arm drawn in the app no longer matches the real one.
        </p>
      </Card>

      {run === null ? (
        <>
          <Card className="gap-4">
            <StepTitle n={1} title="Which arm?" />
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Arm">
              {arms.map((option) => (
                <button
                  key={option.name}
                  type="button"
                  role="radio"
                  aria-checked={option.name === arm}
                  onClick={() => setArm(option.name)}
                  className={cn(
                    'flex h-12 cursor-pointer items-center rounded-sm px-5 text-[15px] font-semibold',
                    option.name === arm ? 'bg-ink text-white' : 'bg-surface text-ink hover:bg-surface-2'
                  )}
                >
                  {armLabel(wire, option.name)}
                </button>
              ))}
            </div>

            <StepTitle n={2} title="How?" />
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3" role="radiogroup" aria-label="How to zero">
              {METHODS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={option.id === method}
                  disabled={option.id === 'auto' && plan.error !== null}
                  onClick={() => setMethod(option.id)}
                  className={cn(
                    'flex cursor-pointer flex-col gap-2.5 rounded-md border-2 p-2.5 text-left disabled:cursor-not-allowed disabled:opacity-50',
                    option.id === method ? 'border-ink bg-card' : 'border-surface bg-surface hover:border-line-strong'
                  )}
                >
                  <Clip wire={wire} kind={option.clip} label={`${option.title}: ${option.about}`} />
                  <span className="flex flex-col gap-0.5 px-1.5 pb-1">
                    <span className="flex items-center gap-2 text-[15px] font-semibold">
                      {option.title}
                      {option.recommended && plan.error === null && (
                        <span className="rounded-[5px] bg-accent px-1.5 py-0.5 text-[11px] font-semibold">
                          Recommended
                        </span>
                      )}
                    </span>
                    <span className="text-[13px] leading-[18px] text-muted">
                      {option.id === 'auto' && plan.error !== null
                        ? 'Not available for this arm yet: zero it by hand.'
                        : option.about}
                    </span>
                  </span>
                </button>
              ))}
            </div>

            <StepTitle n={3} title="Go" />
            <div className="flex flex-wrap items-center gap-3">
              {method === 'auto' && (
                <Button variant="dark" disabled={why !== null || busy} onClick={() => void begin('auto')}>
                  {action.pending === 'auto' ? <Spinner /> : <Crosshair />}
                  Get {label.toLowerCase()} ready
                </Button>
              )}
              {method === 'sweep' && (
                <Button variant="dark" disabled={why !== null || busy} onClick={() => void begin('sweep')}>
                  {action.pending === 'sweep' ? <Spinner /> : <Hand />}
                  Make {label.toLowerCase()} limp
                </Button>
              )}
              {method === 'pose' && (
                <Button variant="dark" disabled={why !== null || busy} onClick={() => setConfirming('pose')}>
                  {action.pending === 'working' ? <Spinner /> : <Crosshair />}
                  Save zero where it stands
                </Button>
              )}
              <span className={cn('text-sm', why === null ? 'text-muted' : 'text-warn')}>
                {why ??
                  (method === 'auto'
                    ? 'Nothing moves yet: next you check the arm is parked, then start it.'
                    : method === 'sweep'
                      ? 'Support the arm: its joints go limp so you can move them.'
                      : 'Nothing moves. Pose the arm as the clip ends first.')}
              </span>
            </div>
          </Card>

          <details className="group rounded-lg bg-card px-5 py-3.5">
            <summary className="cursor-pointer text-sm font-semibold text-muted hover:text-ink">More</summary>
            <div className="flex flex-col gap-4 pt-4">
              <div className="flex flex-wrap items-center gap-3">
                <Button variant="quiet" size="sm" disabled={!down || busy} onClick={() => setConfirming('restore')}>
                  <RotateCcw className="size-4" />
                  Put back the factory zero
                </Button>
                <span className="text-sm text-muted">Undoes every zero set since Anvil shipped the arm.</span>
              </div>
              <label className="flex flex-wrap items-center gap-3 text-sm">
                Only these joints
                <input
                  className="h-11 w-48 rounded-sm border border-line-strong bg-card px-3 outline-none focus:border-ink"
                  placeholder="all, or joint_1, joint_2"
                  value={joints}
                  onChange={(event) => setJoints(event.target.value)}
                />
                <span className="text-muted">for Automatic and By hand</span>
              </label>
              <label className="flex items-center gap-3 text-sm">
                <Switch checked={allowMissing} onCheckedChange={setAllowMissing} />
                Go on without a joint that does not answer
              </label>
            </div>
          </details>
        </>
      ) : (
        <Card className="gap-4">
          {run === 'auto' && status && (
            <Auto
              status={status}
              label={armLabel(wire, status.arm ?? '')}
              wire={wire}
              busy={busy}
              onStart={() => setConfirming('start')}
              onHold={() => void post('hold', () => call(client.POST('/api/v1/zeroing/hold')))}
              onCommit={() => void commit()}
              onAbort={() => void abort()}
            />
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
        </Card>
      )}

      {results !== null && run === null && <Outcomes title={results.title} outcomes={results.outcomes} />}
      {Array.isArray(status?.result) && run === null && results === null && (
        <Outcomes title="Zero saved" outcomes={status.result as Outcome[]} />
      )}
      {status?.error && <ErrorNote error={new Error(`Reading the run stopped: ${status.error}`)} />}
      <ErrorNote error={action.error ?? error} />

      <Dialog open={confirming !== null} onOpenChange={(open) => !open && setConfirming(null)}>
        {confirming === 'pose' && (
          <Confirm
            title={`Save ${label.toLowerCase()}'s zero where it stands?`}
            description="Every joint that answers takes the angle it is at now as its zero. The factory zero is kept, under More, to go back to."
            action="Save zero"
            onConfirm={() => {
              setConfirming(null)
              void zeroInPlace('working')
            }}
          />
        )}
        {confirming === 'restore' && (
          <Confirm
            title={`Put back ${label.toLowerCase()}'s factory zero?`}
            description="Every joint that answers goes back to the zero Anvil set when it shipped the arm. Nothing moves."
            action="Put it back"
            onConfirm={() => {
              setConfirming(null)
              void zeroInPlace('restore')
            }}
          />
        )}
        {confirming === 'start' && (
          <Confirm
            title="Start the automatic run?"
            description="The arm drives itself into each of its stops, under power, for about four minutes. Keep clear of it and stay close."
            action="Start: the arm moves"
            danger
            onConfirm={() => {
              setConfirming(null)
              void post('start', () => call(client.POST('/api/v1/zeroing/start')))
            }}
          />
        )}
      </Dialog>
    </div>
  )
}

function StepTitle({ n, title }: { n: number; title: string }) {
  return (
    <h3 className="flex items-center gap-2.5 text-[17px] font-semibold">
      <span className="flex size-7 items-center justify-center rounded-full bg-ink text-sm text-white">{n}</span>
      {title}
    </h3>
  )
}

function Confirm({
  title,
  description,
  action,
  danger,
  onConfirm,
}: {
  title: string
  description: string
  action: string
  danger?: boolean
  onConfirm: () => void
}) {
  return (
    <DialogContent title={title} description={description} className="max-w-120">
      <div className="flex justify-end gap-2.5">
        <DialogClose asChild>
          <Button variant="quiet">Cancel</Button>
        </DialogClose>
        <Button variant={danger ? 'danger' : 'dark'} onClick={onConfirm}>
          {action}
        </Button>
      </div>
    </DialogContent>
  )
}

/** A run's headline: what to do now, and what the arm is doing. */
function RunHead({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <h3 className="text-lg font-semibold">{title}</h3>
      <p className="text-[15px] leading-6 text-ink-2">{children}</p>
    </div>
  )
}

/** A hand sweep under way: a bar per joint filling as it is swept, and Save once any is ready. */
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
  onCommit: (joint?: string | null) => void
  onAbort: () => void
}) {
  const joints = (status.progress ?? []) as SweptJoint[]
  const unarmed = (status.armed ?? []).filter((joint) => (joint.armed as { error?: string } | null)?.error)
  const ready = joints.filter((joint) => joint.reading.ok?.readiness?.blocker === null)
  return (
    <div className="flex flex-col gap-4">
      <RunHead title={`${label} is limp: move each joint to both its stops`}>
        Push each joint gently until it stops, one way and then the other. Its bar fills as it goes, and turns green
        once it can be zeroed.
      </RunHead>
      {unarmed.map((joint) => (
        <p key={String(joint.joint)} className="text-sm text-bad-ink">
          {String(joint.joint)} did not go limp: {String((joint.armed as { error: string }).error)}
        </p>
      ))}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {joints.map((joint) => {
          const read = joint.reading.ok
          const readiness = read?.readiness ?? null
          const isReady = readiness?.blocker === null
          const share = Math.min(100, readiness?.coverage_percent ?? 0)
          return (
            <div key={joint.joint} className="flex flex-col gap-1.5 rounded-md bg-surface px-3.5 py-2.5">
              <div className="flex items-center gap-2 text-sm">
                <span className="font-semibold">{joint.joint}</span>
                <span className="font-mono text-muted">
                  {read ? `${read.current_deg >= 0 ? '+' : ''}${read.current_deg.toFixed(0)}°` : '—'}
                </span>
                <span className={cn('ml-auto', isReady ? 'font-semibold text-ok-ink' : 'text-muted')}>
                  {read ? sweepNote(readiness) : 'Not answering'}
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-card">
                <div
                  className={cn('h-full transition-[width]', isReady ? 'bg-ok' : 'bg-ink')}
                  style={{ width: `${isReady ? 100 : share}%` }}
                />
              </div>
            </div>
          )
        })}
      </div>
      <div className="flex flex-wrap justify-end gap-2.5">
        <Button variant="quiet" disabled={busy} onClick={onAbort}>
          <Square className="size-4" />
          Cancel
        </Button>
        <Button variant="dark" disabled={ready.length === 0 || busy} onClick={() => onCommit(null)}>
          {pending === 'commit' ? <Spinner /> : <Check />}
          {ready.length === joints.length ? 'Save zero' : `Save zero for ${ready.length} of ${joints.length} joints`}
        </Button>
      </div>
    </div>
  )
}

/** The automatic run, from parked and ready to start, through its steps, to saving its zero. */
export function Auto({
  status,
  label,
  wire,
  busy,
  onStart,
  onHold,
  onCommit,
  onAbort,
}: {
  status: Status
  label: string
  wire?: WorkcellWire | null
  busy: boolean
  onStart: () => void
  onHold: () => void
  onCommit: () => void
  onAbort: () => void
}) {
  const progress = status.progress as AutoProgress | null
  const phase = progress?.phase ?? 'ready'
  const share = progress && progress.steps > 0 ? (100 * progress.step) / progress.steps : 0
  return (
    <div className="flex flex-col gap-4">
      {phase === 'ready' && (
        <div className="grid grid-cols-1 items-center gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <Clip wire={wire} kind="zero-auto" label="The automatic run, from parked at rest" />
          <RunHead title={`Park ${label.toLowerCase()} at rest, then start`}>
            Rest the arm as the clip starts, and clear everything around it.
            {status.gripper_left_out && ` ${status.gripper_left_out}; the arm is zeroed without it.`}
          </RunHead>
        </div>
      )}
      {phase !== 'ready' && (
        <RunHead
          title={
            phase === 'running'
              ? `Zeroing ${label.toLowerCase()}…`
              : phase === 'finished'
                ? 'Done: save the zero it found'
                : phase === 'held'
                  ? 'Held where it stopped'
                  : 'Let go'
          }
        >
          {phase === 'running' && 'Keep clear. Hold stops it where it is, torque on.'}
          {phase === 'finished' && 'The arm is back at rest. Save to write its new zero.'}
          {phase === 'held' && (progress?.why ?? 'Support the arm before letting go.')}
        </RunHead>
      )}
      {progress && phase !== 'ready' && (
        <div className="flex flex-col gap-1.5">
          <div className="h-3 overflow-hidden rounded-full bg-surface">
            <div
              className={cn('h-full transition-[width]', phase === 'finished' ? 'bg-ok' : 'bg-ink')}
              style={{ width: `${phase === 'finished' ? 100 : share}%` }}
            />
          </div>
          <span className="text-[13px] text-muted">
            Step {progress.step} of {progress.steps} · {progress.found.length} stops found
          </span>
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
            Hold
          </Button>
        )}
        {/* Stopping a run under way is Hold: letting go of an arm the run carries drops it. */}
        {(phase === 'held' || phase === 'finished' || status.error) && (
          <Button variant="quiet" disabled={busy} onClick={onAbort} title="The arm falls under gravity: support it">
            <Square className="size-4" />
            Let go (support the arm first)
          </Button>
        )}
        {phase === 'finished' && (
          <Button variant="dark" disabled={busy} onClick={onCommit}>
            <Check className="size-4" />
            Save zero
          </Button>
        )}
      </div>
    </div>
  )
}

/** What a zeroing came to: a chip per joint, green where it was zeroed, red with why where not. */
export function Outcomes({ title, outcomes }: { title: string; outcomes: Outcome[] }) {
  const read = outcomes.map((outcome, index) => ({ joint: outcome.joint ?? `#${index + 1}`, ...outcomeOf(outcome) }))
  const failed = read.filter((joint) => !joint.ok)
  return (
    <Card className={cn('gap-3 border-2', failed.length === 0 ? 'border-ok-line' : 'border-warn/40')}>
      <span className="text-[15px] font-semibold">
        {failed.length === 0 ? title : `${title}, but ${failed.length} of ${read.length} joints were not zeroed`}
      </span>
      <div className="flex flex-wrap gap-1.5">
        {read.map((joint) => (
          <span
            key={joint.joint}
            title={joint.why || undefined}
            className={cn(
              'flex items-center gap-1 rounded-[6px] px-2 py-1 text-[13px] font-semibold',
              joint.ok ? 'bg-ok-bg text-ok-ink' : 'bg-warn-bg text-warn'
            )}
          >
            {joint.ok ? <Check className="size-3.5" /> : <X className="size-3.5" />}
            {joint.joint}
          </span>
        ))}
      </div>
      {failed.map((joint) => (
        <span key={joint.joint} className="text-sm text-muted">
          {joint.joint}: {joint.why || 'not zeroed'}
        </span>
      ))}
    </Card>
  )
}
