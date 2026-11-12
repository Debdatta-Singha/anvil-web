import { Headset, X } from 'lucide-react'
import { useState } from 'react'

import { SetUp } from '@/components/SetUp'
import { questProblemOf, type Glance } from '@/pages/control/glance'

/**
 * Why teleop is not driving yet, said in full where the operator is waiting on it: the robot is up for the Quest and
 * the headset is not ready. Elsewhere that is one calm line on the status strip. Closed, it stays closed until the
 * headset is held up by something else.
 */
export function QuestWaiting({ glance }: { glance: Glance }) {
  const [closedFor, setClosedFor] = useState<string | null>(null)
  const phase = glance.robot?.phase
  const problem = phase === 'up' || phase === 'homing' ? questProblemOf(glance.driver) : null
  if (problem === null || problem === closedFor) return null
  return (
    <div
      role="alert"
      className="flex shrink-0 items-start gap-3 rounded-lg border border-warn/30 bg-warn-bg px-5 py-3.5 text-warn"
    >
      <Headset className="mt-0.5 size-5 shrink-0" />
      <div className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
        <span className="font-semibold">Teleop is waiting on the Quest</span>
        <span className="text-ink">{problem}</span>
        <span className="text-muted">The robot is up and holding. Teleop starts once the headset is ready.</span>
      </div>
      <SetUp what="quest" />
      <button
        type="button"
        aria-label="Close"
        className="cursor-pointer text-muted hover:text-ink"
        onClick={() => setClosedFor(problem)}
      >
        <X className="size-4" />
      </button>
    </div>
  )
}
