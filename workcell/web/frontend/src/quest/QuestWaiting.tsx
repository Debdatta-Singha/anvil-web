import { Headset, TriangleAlert, X } from 'lucide-react'
import { useState } from 'react'

import { SetUp } from '@/components/SetUp'
import { questProblemOf, type Glance } from '@/pages/control/glance'

/**
 * Why teleop is not driving, said in full where the operator is waiting on it: the robot is up for the Quest and the
 * headset is not ready, or the driver stopped. Elsewhere that is a notice in the bell. A headset not ready, closed,
 * stays closed until the headset is held up by something else; a stopped driver is a fault, and stays.
 */
export function QuestWaiting({ glance }: { glance: Glance }) {
  const [closedFor, setClosedFor] = useState<string | null>(null)
  const phase = glance.robot?.phase
  const problem = phase === 'up' || phase === 'homing' ? questProblemOf(glance.driver) : null
  if (problem?.stopped) {
    return (
      <div
        role="alert"
        className="flex shrink-0 items-start gap-3 rounded-lg border border-bad-line bg-bad-bg px-5 py-3.5 text-bad-ink"
      >
        <TriangleAlert className="mt-0.5 size-5 shrink-0" />
        <div className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
          <span className="font-semibold">Quest teleop stopped: the arms hold where they were.</span>
          <span>{problem.text}</span>
          <span>To drive again, Deactivate, then Activate again.</span>
        </div>
      </div>
    )
  }
  if (problem === null || problem.text === closedFor) return null
  return (
    <div
      role="alert"
      className="flex shrink-0 items-start gap-3 rounded-lg border border-warn/30 bg-warn-bg px-5 py-3.5 text-warn"
    >
      <Headset className="mt-0.5 size-5 shrink-0" />
      <div className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
        <span className="font-semibold">Teleop is waiting on the Quest</span>
        <span className="text-ink">{problem.text}</span>
        <span className="text-muted">The robot is up and holding. Teleop starts once the headset is ready.</span>
      </div>
      <SetUp what="quest" />
      <button
        type="button"
        aria-label="Close"
        className="cursor-pointer text-muted hover:text-ink"
        onClick={() => setClosedFor(problem.text)}
      >
        <X className="size-4" />
      </button>
    </div>
  )
}
