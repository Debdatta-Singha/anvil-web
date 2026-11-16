import { ArrowRight } from 'lucide-react'

import type { Mode } from '@/api/workcell'
import openarmAssembleUrl from '@/assets/animations/openarm-assemble.json?url'
import openyamAssembleUrl from '@/assets/animations/openyam-assemble-3d.json?url'
import { Animation } from '@/components/Animation'
import { Button } from '@/components/ui/Button'

import { ControlLabel } from '../mode/ControlLabel'
import type { ChecksOutcome } from './HardwareChecks'
import { StepLayout } from './StepLayout'

/** Step 6: what was set up, and how to drive it from here; going on from it ends the guide, which then no longer opens
 * as the page starts. */
export function Ready({
  mode,
  online,
  checks,
  onFinish,
}: {
  mode: Mode | null
  online: boolean
  checks: ChecksOutcome
  onFinish: () => void
}) {
  const quest = mode?.control === 'quest'

  const summary = [
    { key: 'Robot', value: mode?.robotLabel ?? 'None chosen' },
    { key: 'Control', value: <ControlLabel control={mode?.control} /> },
    {
      key: 'Hardware checks',
      value: checks === 'passed' ? 'All passed' : checks === 'reminders' ? 'Passed, with reminders' : 'Not run yet',
    },
    { key: 'Internet', value: online ? 'Online' : 'Offline' },
  ]

  return (
    <StepLayout
      title={
        checks !== null
          ? `Your ${mode?.robotLabel ?? 'robot'} is ready.`
          : `Your ${mode?.robotLabel ?? 'robot'} is set up.`
      }
      lead={
        quest
          ? 'Activate on the command center brings the robot up, homes the robot and attaches the Quest. After the homing run, nothing moves until you clutch in.'
          : mode?.control === 'remote'
            ? 'Activate on the command center brings the robot up, homes the robot and takes commands from your program. How to send them is on the Control tab.'
            : mode?.control === 'keyboard'
              ? 'Activate on the command center brings the robot up and homes the robot. Then fly the gripper with the keys, or click where it should go.'
              : 'Activate on the command center brings the robot up, homes the robot and attaches the leader arms. Move the leaders and the followers mirror them.'
      }
      // The robot setting the Anvil mark together, as the operator has just set the robot up.
      aside={
        <Animation
          src={mode?.family === 'openyam' ? openyamAssembleUrl : openarmAssembleUrl}
          loops={2}
          className="h-32 w-40 shrink-0 max-md:hidden"
        />
      }
      actions={
        <Button variant="dark" size="md" className="h-13 px-6 text-base" onClick={onFinish}>
          Open Command Center
          <ArrowRight className="size-4.5" />
        </Button>
      }
    >
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line bg-line">
        {summary.map((row) => (
          <div key={row.key} className="flex flex-col gap-1 bg-card px-4 py-3.5">
            <span className="text-[13px] text-muted">{row.key}</span>
            <span className="text-[17px] font-semibold">{row.value}</span>
          </div>
        ))}
      </div>
    </StepLayout>
  )
}
