import { useCallback } from 'react'
import { Link, useSearchParams } from 'react-router'

import type { UrdfJoint } from '@/api/motors'
import { buttonVariants } from '@/components/ui/Button'
import { cn } from '@/lib/utils'

import { Errors } from '../robot-info/Errors'
import { MotorData } from '../robot-info/MotorData'
import { RobotActions } from '../robot-info/RobotActions'
import { RobotView } from '../robot-info/RobotView'
import { problemsOf, type Glance } from './glance'

const VIEWS = [
  { id: 'map', label: 'Robot view' },
  { id: 'motors', label: 'Motor data' },
  { id: 'errors', label: 'Errors' },
] as const

type View = (typeof VIEWS)[number]['id']

function isView(value: string | null): value is View {
  return VIEWS.some((view) => view.id === value)
}

/**
 * Robot info: the robot drawn live with its joints' details, its motors in a table, and what went wrong, with the
 * stack's own controls above them. The view and the tapped joint are in the address, so a tile or a motor chip links
 * straight to them.
 */
export function InfoTab({
  glance,
  joints,
  restarting,
  onRestart,
}: {
  glance: Glance
  joints: UrdfJoint[] | undefined
  restarting: boolean
  onRestart: () => void
}) {
  const { robot, state, motors, health, saved, hardware } = glance
  const [params, setParams] = useSearchParams()
  const view: View = isView(params.get('view')) ? (params.get('view') as View) : 'map'
  const joint = params.get('joint')
  const selected = joint === null || Number.isNaN(Number(joint)) ? null : Number(joint)
  const go = useCallback(
    (next: View, actuator: number | null) => {
      const wanted: Record<string, string> = {}
      if (next !== 'map') wanted.view = next
      if (actuator !== null) wanted.joint = String(actuator)
      setParams(wanted, { replace: true })
    },
    [setParams]
  )
  const problems = problemsOf(glance)

  return (
    <section className="flex min-h-[560px] min-w-0 flex-1 flex-col overflow-hidden rounded-lg bg-card lg:min-h-0">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line px-4 py-2.5">
        <div role="tablist" aria-label="Robot info" className="flex gap-1 rounded-md bg-surface p-1">
          {VIEWS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={view === id}
              onClick={() => go(id, view === id || id === 'map' ? selected : null)}
              className={cn(
                'flex h-9 cursor-pointer items-center gap-2 rounded-[10px] px-3.5 text-sm',
                view === id ? 'bg-ink font-semibold text-white' : 'font-medium hover:bg-surface-2'
              )}
            >
              {label}
              {id === 'errors' && problems > 0 && (
                <span className="flex h-5.5 min-w-5.5 items-center justify-center rounded-full bg-bad px-1.5 text-xs font-bold text-white">
                  {problems}
                </span>
              )}
            </button>
          ))}
        </div>
        <span className="flex-1" />
        <RobotActions robot={robot} hasWorkcell={saved !== null} restarting={restarting} onRestart={onRestart} />
      </div>
      {saved === null ? (
        <div className="m-auto flex max-w-100 flex-col items-center gap-3 p-6 text-center">
          <span className="text-xl font-semibold">No workcell chosen yet</span>
          <span className="text-[15px] text-muted">
            Robot info draws the workcell that is saved. Pick the robot and how you drive it with the mode button in the
            header.
          </span>
          <Link to="/setup" className={buttonVariants({ variant: 'dark', size: 'md' })}>
            Open the setup guide
          </Link>
        </div>
      ) : view === 'map' ? (
        <RobotView glance={glance} joints={joints} selected={selected} onSelect={(actuator) => go('map', actuator)} />
      ) : view === 'motors' ? (
        <MotorData
          robot={robot}
          motors={motors}
          state={state}
          health={health}
          saved={saved}
          hardware={hardware}
          onShow={(actuator) => go('map', actuator)}
        />
      ) : (
        <Errors glance={glance} onShow={(actuator) => go('map', actuator)} />
      )}
    </section>
  )
}
