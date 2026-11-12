import { Minimize } from 'lucide-react'
import { useCallback, useState } from 'react'
import { Navigate, useLocation } from 'react-router'

import { track } from '@/api/analytics'
import { activate, restart, type Step, type StepId } from '@/api/teleop'
import { ErrorNote } from '@/components/ErrorNote'
import { FaultNotice } from '@/components/FaultNotice'
import { useHealth } from '@/health/context'
import { StatusStrip } from '@/health/Notices'
import { useFullscreen } from '@/lib/useFullscreen'
import { cn } from '@/lib/utils'
import { QuestWaiting } from '@/quest/QuestWaiting'

import { ControlHeader, ControlTabs, type Tab } from './control/ControlHeader'
import { DataTab } from './control/DataTab'
import type { Run } from './control/glance'
import { InfoTab } from './control/InfoTab'
import { SimTab } from './control/SimTab'
import { TeleopTab } from './control/TeleopTab'

/**
 * The Command Center, the one screen: the header with the robot's controls and the health tiles, then Teleop, the
 * cameras and the recording, Robot info, at `/info`, Sim, the sim's world to drive the robot in, at `/sim` while the
 * robot is in the sim, or Data, the sessions and episodes on the box, at `/data`. What
 * each reads is the page's health, read once for every page. Any tab fills the screen alone, nothing else on it but the
 * way back, where the way in was: Teleop as the view it shows, edge to edge.
 */
export function ControlCenter() {
  const { pathname } = useLocation()
  const tab: Tab = pathname.startsWith('/info')
    ? 'info'
    : pathname.startsWith('/data')
      ? 'data'
      : pathname.startsWith('/sim')
        ? 'sim'
        : 'teleop'
  const { glance, joints, reloadWorkcell } = useHealth()
  const { robot } = glance

  const [run, setRun] = useState<Run | null>(null)
  const start = useCallback(async (kind: Run['kind']) => {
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
    const done = await (kind === 'activate' ? activate(onStep) : restart(onStep))
    // The run is the page's own sequence: the backend sees each of its calls, never how the whole went.
    track('Activate Finished', { kind, done, failed_step: failedStep })
    setRun((now) => (done || now === null ? null : { ...now, step: null }))
  }, [])
  const running = run !== null && run.failed === null
  const [fullscreen, setFullscreen] = useState(false)
  const leaveFullscreen = useCallback(() => setFullscreen(false), [])
  const idle = useFullscreen(fullscreen, leaveFullscreen)

  return (
    <div className={cn('flex h-full min-h-0 flex-col', idle && 'cursor-none')}>
      {!fullscreen && (
        <>
          <ControlHeader
            glance={glance}
            run={running ? run : null}
            onActivate={() => void start('activate')}
            onWorkcellChanged={reloadWorkcell}
          />
          <ControlTabs tab={tab} glance={glance} onFullscreen={() => setFullscreen(true)} />
        </>
      )}
      {fullscreen && (
        <button
          type="button"
          aria-label="Leave full screen"
          title="Leave full screen (Esc)"
          className={cn(
            'fixed top-3 right-4 z-50 flex size-10 cursor-pointer items-center justify-center rounded-sm bg-ink/70 text-white transition-opacity duration-300 hover:bg-ink',
            idle && 'opacity-0'
          )}
          onClick={leaveFullscreen}
        >
          <Minimize className="size-5" />
        </button>
      )}
      <main
        className={cn(
          'flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto',
          !fullscreen ? 'px-5 pt-4 pb-4' : tab !== 'teleop' && tab !== 'sim' && 'pt-4 pr-16 pb-4 pl-5'
        )}
      >
        {!fullscreen && <StatusStrip />}
        {!fullscreen && run?.failed && robot?.phase !== 'estopped' && (
          <div className="flex shrink-0 flex-col gap-1">
            <span className="text-sm font-semibold text-bad-ink">
              {run.kind === 'activate' ? 'Activate' : 'Restart'} stopped at “{run.failed.id}”:
            </span>
            <ErrorNote error={run.failed.error} />
          </div>
        )}
        {!fullscreen && <FaultNotice robot={robot} />}
        {!fullscreen && <QuestWaiting glance={glance} />}
        {tab === 'teleop' ? (
          <TeleopTab glance={glance} onRestart={() => void start('restart')} fullscreen={fullscreen} idle={idle} />
        ) : tab === 'data' ? (
          <DataTab glance={glance} />
        ) : tab === 'sim' ? (
          robot !== undefined && !robot.sim ? (
            <Navigate to="/" replace />
          ) : (
            <SimTab glance={glance} onRestart={() => void start('restart')} fullscreen={fullscreen} />
          )
        ) : (
          <InfoTab
            glance={glance}
            joints={joints}
            restarting={running && run.kind === 'restart'}
            onRestart={() => void start('restart')}
          />
        )}
      </main>
    </div>
  )
}
