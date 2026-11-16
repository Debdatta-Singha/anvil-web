import { ArrowRight, Check, CircleCheck, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router'

import { track } from '@/api/analytics'
import { call, client } from '@/api/client'
import { useRobot } from '@/api/robot'
import { CONTROLS, modeOf, savedWorkcell, type DriverPreference, type WorkcellWire } from '@/api/workcell'
import { RunNotes } from '@/components/RobotRun'
import { useHealth } from '@/health/context'
import { StatusStrip } from '@/health/Notices'
import { Button } from '@/components/ui/Button'
import { ErrorNote } from '@/components/ErrorNote'
import { cn } from '@/lib/utils'

import { Cameras } from './setup/Cameras'
import { HardwareChecks, type ChecksOutcome } from './setup/HardwareChecks'
import { Internet, type NetworkStatus } from './setup/Internet'
import { Mechanical } from './setup/Mechanical'
import { Ready } from './setup/Ready'
import { ControlHeader } from './control/ControlHeader'
import { YourSystem } from './setup/YourSystem'

/** The guide's steps, by the names `preferences.setup_guide.completed` keeps the finished ones under. */
const STEPS = ['internet', 'system', 'mechanical', 'cameras', 'checks', 'ready'] as const
type StepId = (typeof STEPS)[number]

function patchGuide(guide: { completed?: StepId[]; hidden?: boolean }) {
  return call(client.PATCH('/api/v1/preferences', { body: { setup_guide: guide } }))
}

/**
 * The setup guide: six steps on a rail, any of them opened from it, exited at any point. It opens on the first step
 * that still needs the operator, and says plainly of one that does not. It never moves the robot.
 */
export function SetupGuide() {
  const navigate = useNavigate()
  const robot = useRobot()
  const { glance, reloadWorkcell } = useHealth()
  // `null` until what the box says is done has been read, then the step shown.
  const [step, setStep] = useState<StepId | null>(null)
  // The steps the operator finished, `undefined` until the preferences are read.
  const [completed, setCompleted] = useState<StepId[] | undefined>(undefined)
  const [network, setNetwork] = useState<NetworkStatus | undefined>(undefined)
  const [networkError, setNetworkError] = useState<unknown>(null)
  const [checkingNetwork, setCheckingNetwork] = useState(false)
  // `undefined` while it is being read, `null` while none has been saved.
  const [saved, setSaved] = useState<WorkcellWire | null | undefined>(undefined)
  // Why the saved workcell or the guide's progress did not read: a broken file says so here rather than reading as
  // none saved, and progress that did not read is not saved over.
  const [loadError, setLoadError] = useState<unknown>(null)
  const [progressUnread, setProgressUnread] = useState(false)
  const [preference, setPreference] = useState<DriverPreference>({})
  const [checks, setChecks] = useState<ChecksOutcome>(null)
  // The step is the page's alone, not in its URL: where operators reach and where they stop is only known here.
  useEffect(() => {
    if (step !== null) track('Setup Guide Step Viewed', { step })
  }, [step])

  // Up to a couple of seconds: the backend waits on the internet to answer.
  const readNetwork = useCallback(
    () =>
      call(client.GET('/api/v1/system/network')).then(
        (status) => {
          setNetwork(status)
          setNetworkError(null)
        },
        (refused: unknown) => setNetworkError(refused)
      ),
    []
  )
  function checkNetwork() {
    setCheckingNetwork(true)
    void readNetwork().finally(() => setCheckingNetwork(false))
  }
  // The workcell and the driver chosen with it, which together are the mode.
  const loadSaved = useCallback(
    () =>
      Promise.all([
        savedWorkcell().then(setSaved, (refused: unknown) => {
          setSaved(null)
          setLoadError(refused)
        }),
        call(client.GET('/api/v1/preferences')).then(setPreference, () => setPreference({})),
      ]),
    []
  )

  useEffect(() => {
    void readNetwork()
    void loadSaved()
    call(client.GET('/api/v1/preferences')).then(
      (preferences) => {
        setCompleted(preferences.setup_guide.completed.filter((id): id is StepId => STEPS.includes(id as StepId)))
      },
      (refused: unknown) => {
        setCompleted([])
        setProgressUnread(true)
        setLoadError(refused)
      }
    )
  }, [readNetwork, loadSaved])

  // Done is what the box can see for itself, online, a workcell saved, the checks passed, or the operator finishing
  // the step; Ready is where the guide ends, never a step to do.
  const online = network?.internet === true
  const finished = completed ?? []
  // The checks as this visit ran them, else as a run before left them.
  const checksNow: ChecksOutcome = checks ?? (finished.includes('checks') ? 'passed' : null)
  const done: Record<StepId, boolean> = {
    internet: online || finished.includes('internet'),
    system: (saved !== null && saved !== undefined) || finished.includes('system'),
    mechanical: finished.includes('mechanical'),
    checks: checksNow !== null,
    cameras: finished.includes('cameras'),
    ready: false,
  }
  /** The first step after the one at `from` still to do, else Ready. */
  const nextToDo = (from: number): StepId => STEPS.slice(from + 1).find((id) => !done[id]) ?? 'ready'
  const settled = completed !== undefined && saved !== undefined && (network !== undefined || networkError !== null)
  if (step === null && settled) setStep(nextToDo(-1))

  const go = (next: StepId) => setStep(next)
  /** The operator finished `id`: kept, and on to the next step still to do. */
  function finish(id: StepId) {
    const now = finished.includes(id) ? finished : [...finished, id]
    setCompleted(now)
    if (!progressUnread) void patchGuide({ completed: now }).catch(() => undefined)
    setStep(nextToDo(STEPS.indexOf(id)))
  }

  /** What a run of the checks came to: shown, and kept as the step done, reminders and all, since none holds it up. */
  const checksRan = useCallback(
    (outcome: 'passed' | 'reminders') => {
      setChecks(outcome)
      if (completed === undefined || completed.includes('checks')) return
      const now = [...completed, 'checks' as const]
      setCompleted(now)
      if (!progressUnread) void patchGuide({ completed: now }).catch(() => undefined)
    },
    [completed, progressUnread]
  )

  /** Out to the command center, the guide done with: it no longer opens as the page starts. */
  function finishGuide() {
    void patchGuide({ hidden: true }).catch(() => undefined)
    exit()
  }

  const exit = () => navigate('/')
  const mode = saved ? modeOf(saved, preference) : null
  const index = step === null ? 0 : STEPS.indexOf(step)
  const defaultLink = network?.interfaces.find((link) => link.name === network.default_route)
  const subs: Record<StepId, string> = {
    internet:
      network === undefined
        ? 'Checking…'
        : online
          ? `Online · ${defaultLink?.ssid ?? (defaultLink?.kind === 'ethernet' ? 'Ethernet' : network.default_route)}`
          : 'Offline',
    system: mode
      ? `${mode.robotLabel} · ${CONTROLS.find((control) => control.id === mode.control)?.label}`
      : 'Robot and control',
    mechanical: 'Mounting, cables, power',
    checks:
      checksNow === 'passed'
        ? 'All passed'
        : checksNow === 'reminders'
          ? 'Passed, with reminders'
          : 'CAN, motors, cameras, headset',
    cameras: 'Place and focus',
    ready: 'Open Command Center',
  }
  // What the banner on a done step says made it done.
  const doneWhy: Record<StepId, string> = {
    internet: online
      ? `This machine is online, ${subs.internet.replace('Online · ', 'on ')}.`
      : 'You finished this step.',
    system: mode ? `Saved: ${subs.system}.` : 'You finished this step.',
    mechanical: 'You finished this step.',
    checks: checksNow === 'reminders' ? 'The checks ran, with a few reminders below.' : 'Every check passed.',
    cameras: 'You finished this step.',
    ready: '',
  }
  const labels: Record<StepId, string> = {
    internet: 'Internet',
    system: 'Your system',
    mechanical: 'Mechanical setup',
    checks: 'Hardware checks',
    cameras: 'Cameras',
    ready: 'Ready',
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* The Command Center's header, as Settings has it: the robot's buttons where they always are. */}
      <ControlHeader
        withTiles={false}
        glance={glance}
        onWorkcellChanged={() => {
          reloadWorkcell()
          void loadSaved()
        }}
      />
      <main className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3">
        <StatusStrip />
        <RunNotes />
        <div className="flex min-h-0 flex-1 overflow-hidden rounded-lg bg-card max-md:flex-col">
          <nav
            aria-label="Setup steps"
            className="flex w-62 shrink-0 flex-col gap-7 overflow-y-auto bg-ink px-5 py-6 text-white max-md:w-full max-md:p-2"
          >
            <span className="text-lg font-semibold max-md:hidden">Setup guide</span>
            <ol className="flex flex-col gap-1.5 max-md:flex-row max-md:justify-between">
              {STEPS.map((id, i) => {
                const active = id === step
                const stepDone = done[id]
                return (
                  <li key={id}>
                    <button
                      type="button"
                      aria-current={active ? 'step' : undefined}
                      aria-label={`Step ${i + 1}: ${labels[id]}${stepDone ? ', done' : ''}`}
                      onClick={() => go(id)}
                      className={cn(
                        'flex min-h-14 w-full cursor-pointer items-center gap-3.5 rounded-[12px] px-3 py-2.5 text-left max-md:min-h-0 max-md:p-1.5',
                        active ? 'bg-[#1e1e1e] ring-2 ring-accent' : 'hover:bg-[#1e1e1e]'
                      )}
                    >
                      <span
                        className={cn(
                          'flex size-7.5 shrink-0 items-center justify-center rounded-full text-sm font-bold',
                          stepDone
                            ? 'bg-ok text-white'
                            : active
                              ? 'bg-accent text-ink'
                              : 'border-[1.5px] border-[#8c8c88] text-white'
                        )}
                      >
                        {stepDone ? <Check className="size-4.5" strokeWidth={3} /> : i + 1}
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5 max-md:hidden">
                        <span className="flex items-center justify-between gap-2">
                          <span className={cn('text-base font-semibold', stepDone ? 'text-[#a8a8a4]' : 'text-white')}>
                            {labels[id]}
                          </span>
                          {stepDone ? (
                            <span className="rounded-full bg-ok/25 px-2 py-0.5 text-xs font-bold text-[#7ee2a8]">
                              Done
                            </span>
                          ) : (
                            id !== 'ready' && (
                              <span className="shrink-0 rounded-full bg-accent/20 px-2 py-0.5 text-xs font-bold whitespace-nowrap text-accent">
                                To do
                              </span>
                            )
                          )}
                        </span>
                        <span className="text-[13px] leading-[17px] text-[#8c8c88]">{subs[id]}</span>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ol>
            <div className="flex-1 max-md:hidden" />
            <div className="flex flex-col gap-2.5 text-[13px] max-md:hidden leading-[18px] text-[#a8a8a4]">
              <span className="flex items-center gap-2 text-white">
                <span className={cn('size-2 rounded-full', online ? 'bg-accent' : 'bg-[#8c8c88]')} />
                {network === undefined
                  ? 'Checking the network…'
                  : online
                    ? 'This machine is online'
                    : 'This machine is offline'}
              </span>
              <span>Exit anytime. Reopen it from Setup guide at the top of the command center.</span>
            </div>
          </nav>
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="flex items-center justify-between pt-4 pr-5 pl-9 max-md:pl-4">
              <span className="font-mono text-[13px] tracking-[0.08em] text-muted">
                STEP {index + 1} OF {STEPS.length}
                {step !== null && step !== 'ready' && (done[step] ? ' · DONE' : ' · TO DO')}
              </span>
              <button
                type="button"
                onClick={exit}
                className="flex h-11 cursor-pointer items-center gap-2 rounded-[12px] bg-surface px-3.5 text-[15px] font-medium hover:bg-surface-2"
              >
                Exit setup
                <X className="size-4" />
              </button>
            </div>
            {loadError !== null && <ErrorNote error={loadError} className="mx-9 mt-3 max-md:mx-4" />}
            {step === null && (
              <span className="m-auto text-sm text-muted">Finding the first step that still needs you…</span>
            )}
            {step !== null && step !== 'ready' && done[step] && (step !== 'checks' || checks !== null) && (
              <DoneBanner why={doneWhy[step]} next={labels[nextToDo(index)]} onNext={() => go(nextToDo(index))} />
            )}
            {step === 'internet' && (
              <Internet
                network={network}
                error={networkError}
                checking={checkingNetwork}
                onCheck={checkNetwork}
                // Offline, on to the next step with this one still to do.
                onNext={() => (online ? finish('internet') : go(nextToDo(STEPS.indexOf('internet'))))}
              />
            )}
            {step === 'system' && saved !== undefined && (
              <YourSystem
                robot={robot}
                saved={saved}
                mode={mode}
                onBack={() => go('internet')}
                onSaved={() => void loadSaved().then(() => finish('system'))}
                onReload={loadSaved}
              />
            )}
            {step === 'mechanical' && (
              <Mechanical
                yourRobot={mode?.robot ?? null}
                onBack={() => go('system')}
                onNext={() => finish('mechanical')}
              />
            )}
            {step === 'checks' && saved !== undefined && (
              <HardwareChecks
                robot={robot}
                saved={saved}
                mode={mode}
                onBack={() => go('cameras')}
                onOutcome={checksRan}
                onNext={() => go(nextToDo(STEPS.indexOf('checks')))}
              />
            )}
            {step === 'cameras' && saved !== undefined && (
              <Cameras
                saved={saved}
                onBack={() => go('mechanical')}
                onNext={() => finish('cameras')}
                onSaved={loadSaved}
              />
            )}
            {step === 'ready' && <Ready mode={mode} online={online} checks={checksNow} onFinish={finishGuide} />}
          </div>
        </div>
      </main>
    </div>
  )
}

/** Over a step that needs nothing more: said big, with the way on to the next one that does. */
function DoneBanner({ why, next, onNext }: { why: string; next: string; onNext: () => void }) {
  return (
    <div
      role="status"
      className="mx-9 mt-3 flex flex-wrap items-center gap-4 rounded-md border-2 border-ok bg-ok-bg px-5 py-4 max-md:mx-4"
      data-testid="step-done"
    >
      <CircleCheck className="size-9 shrink-0 text-ok" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-lg font-semibold text-ok-ink">Done: nothing to do here</span>
        <span className="text-sm text-ink-2">{why} You can still change it below.</span>
      </div>
      <Button variant="dark" size="md" onClick={onNext}>
        {next === 'Ready' ? 'Go to Ready' : `Next to do: ${next}`}
        <ArrowRight className="size-4" />
      </Button>
    </div>
  )
}
