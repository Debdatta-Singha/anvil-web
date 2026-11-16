import { Power, Square, Undo2 } from 'lucide-react'
import { useCallback, useMemo, useState, type ReactNode } from 'react'

import { track } from '@/api/analytics'
import { call, client } from '@/api/client'
import { useRobot } from '@/api/robot'
import { activate, restart, STEP_LABELS, type Step, type StepId } from '@/api/teleop'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Spinner'
import { useHealth } from '@/health/context'
import { useAction } from '@/lib/useAction'
import { useSteady } from '@/lib/useSteady'
import { cn } from '@/lib/utils'

// How long the Activate button says one step before the next: long enough to read.
const LABEL_STEADY_MS = 1000
import type { Run } from '@/pages/control/glance'

import { RobotRunContext, useRobotRun } from './robotRunContext'

/** Holds the run of Activate or Restart for every page under it, so it carries on as the operator moves between them. */
export function RobotRunProvider({ children }: { children: ReactNode }) {
  const [run, setRun] = useState<Run | null>(null)
  const start = useCallback((kind: Run['kind']) => {
    setRun({ kind, step: null, failed: null })
    let failedStep: StepId | null = null
    const onStep = (id: StepId, step: Step) => {
      if (step.state === 'failed') failedStep = id
      setRun((now) =>
        now === null
          ? now
          : {
              ...now,
              step: step.state === 'running' ? id : now.step,
              failed: step.state === 'failed' ? { id, error: step.error } : now.failed,
            }
      )
    }
    void (kind === 'activate' ? activate(onStep) : restart(onStep)).then((done) => {
      // The run is the page's own sequence: the backend sees each of its calls, never how the whole went.
      track('Activate Finished', { kind, done, failed_step: failedStep })
      setRun((now) => (done || now === null ? null : { ...now, step: null }))
    })
  }, [])
  const stopAction = useAction()
  const runStop = stopAction.run
  const stop = useCallback(() => {
    void runStop('deactivate', () => call(client.DELETE('/api/v1/robot', { body: { dehome: true } })))
  }, [runStop])
  const stopping = stopAction.pending !== null
  const stopError = stopAction.error
  const value = useMemo(() => ({ run, start, stopping, stopError, stop }), [run, start, stopping, stopError, stop])
  return <RobotRunContext.Provider value={value}>{children}</RobotRunContext.Provider>
}

/**
 * Activate, which reads Return to home pose while the robot is up, and Deactivate: the robot's own two buttons, wherever
 * a page offers them, `compact` saying Home for the first where a bar is short of room. Why one was refused is the
 * run's, for the page to say where it has room.
 */
export function RobotButtons({ className, compact = false }: { className?: string; compact?: boolean }) {
  const robot = useRobot()
  const { glance } = useHealth()
  const { run, start, stopping, stop } = useRobotRun()
  const phase = robot?.phase
  const running = run !== null && run.failed === null
  const busy = stopping || running
  const isRecording = glance.recording?.recording === true
  const saved = glance.saved
  // Active already, the button reads Return to home pose and attaches a driver Hold detached too. Never while an
  // episode records, since it moves the robot.
  const canActivate = saved !== null && saved !== undefined && !isRecording && (phase === 'down' || phase === 'up')
  const activateTitle =
    phase === 'up'
      ? `Back to the home pose${glance.driver === null ? ', then attaches the driver' : ''}`
      : `Brings the robot up ${robot?.sim ? 'in the sim' : 'on the hardware'}, moves it to the home pose and attaches the driver`

  // The robot's state is said by the buttons themselves: what Activate does next, or what it is doing now.
  const activating = (running && run.kind === 'activate') || phase === 'starting' || phase === 'homing'
  const nowLabel = run?.step
    ? STEP_LABELS[run.step]
    : phase === 'starting'
      ? 'Activating…'
      : phase === 'homing'
        ? 'Homing…'
        : phase === 'burning_in'
          ? 'Burn-in running'
          : phase === 'up'
            ? robot?.homed === false
              ? compact
                ? 'Home'
                : 'Home the robot'
              : compact
                ? 'Home'
                : 'Return to home pose'
            : 'Activate'
  // Held long enough to read, so a step that passes in a blink is never flashed.
  const activateLabel = useSteady(nowLabel, LABEL_STEADY_MS)

  return (
    <span
      className={cn('flex shrink-0 items-center gap-2', className)}
      data-testid="phase"
      data-phase={phase ?? 'unknown'}
    >
      <Button
        variant="primary"
        size="sm"
        disabled={busy || !canActivate}
        title={isRecording ? 'An episode is recording: stop it first' : activateTitle}
        onClick={() => start('activate')}
      >
        {activating ? <Spinner /> : phase === 'up' ? <Undo2 /> : <Power />}
        {activateLabel}
      </Button>
      <Button
        variant="dark"
        size="sm"
        disabled={busy || (phase !== 'up' && phase !== 'estopped' && phase !== 'failed')}
        title={
          phase === 'burning_in'
            ? 'A burn-in holds the robot: stop it first'
            : phase === 'failed'
              ? 'Turns the torque off where the arms stand, with no dehome after a fault: support them first'
              : phase === 'estopped'
                ? 'Turns the torque off where the arms froze, with no dehome: support them first, or Release, then Deactivate to go back to rest'
                : 'Takes the arms back to rest, then turns the torque off'
        }
        onClick={stop}
      >
        {stopping || phase === 'stopping' ? <Spinner /> : <Square className="size-4 fill-current" />}
        {stopping || phase === 'stopping' ? 'Deactivating…' : 'Deactivate'}
      </Button>
    </span>
  )
}

/** Why the last run of Activate or Restart stopped, and why a Deactivate was refused, where a page has room to say. */
export function RunNotes() {
  const robot = useRobot()
  const { run, stopError } = useRobotRun()
  return (
    <>
      {run?.failed && robot?.phase !== 'estopped' && (
        <div className="flex shrink-0 flex-col gap-1">
          <span className="text-sm font-semibold text-bad-ink">
            {run.kind === 'activate' ? 'Activate' : 'Restart'} stopped at “{run.failed.id}”:
          </span>
          <ErrorNote error={run.failed.error} />
        </div>
      )}
      <ErrorNote error={stopError} />
    </>
  )
}
