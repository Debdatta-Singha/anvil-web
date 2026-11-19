import { useCallback } from 'react'
import { Link, useSearchParams } from 'react-router'

import type { UrdfJoint } from '@/api/motors'
import { FullscreenToggle } from '@/components/Fullscreen'
import { buttonVariants } from '@/components/ui/Button'
import { cn } from '@/lib/utils'

import { Errors } from '../robot-info/Errors'
import { RobotView } from '../robot-info/RobotView'
import { problemsOf, type Glance } from './glance'
import { SwapArms } from './SwapArms'

const VIEWS = [
  { id: 'map', label: 'Robot view' },
  { id: 'errors', label: 'Error log' },
] as const

type View = (typeof VIEWS)[number]['id']

function isView(value: string | null): value is View {
  return VIEWS.some((view) => view.id === value)
}

/**
 * Robot: the robot drawn live beside its motors, each opening its details, and the error log, and for a bimanual
 * OpenYAM the quick fix for its arms crossed. The view and the tapped joint are in the address, so a tile or a motor chip links
 * straight to them.
 */
export function InfoTab({ glance, joints }: { glance: Glance; joints: UrdfJoint[] | undefined }) {
  const { saved } = glance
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
        <div role="tablist" aria-label="Robot" className="flex gap-1 rounded-md bg-surface p-1">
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
        <SwapArms glance={glance} />
        <FullscreenToggle className="bg-surface" />
      </div>
      {saved === null ? (
        <div className="m-auto flex max-w-100 flex-col items-center gap-3 p-6 text-center">
          <span className="text-xl font-semibold">No workcell chosen yet</span>
          <span className="text-[15px] text-muted">
            Robot draws the workcell that is saved. Choose the robot and its control first, in{' '}
            <Link to="/settings?tab=setup" className="font-medium underline hover:text-ink">
              Robot & control
            </Link>
            .
          </span>
          <Link to="/setup" className={buttonVariants({ variant: 'dark', size: 'md' })}>
            Open the setup guide
          </Link>
        </div>
      ) : view === 'map' ? (
        <RobotView glance={glance} joints={joints} selected={selected} onSelect={(actuator) => go('map', actuator)} />
      ) : (
        <Errors glance={glance} onShow={(actuator) => go('map', actuator)} />
      )}
    </section>
  )
}
