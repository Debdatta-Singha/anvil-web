import { Check, RefreshCw } from 'lucide-react'
import { useEffect, useState } from 'react'

import type { RobotStatus } from '@/api/client'
import type { Mode, WorkcellWire } from '@/api/workcell'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/utils'

import { CheckList } from './CheckList'
import { summaryOf } from './checks'
import { MECH_ROBOTS, mechOf } from './assembly'
import { NextButton, StepLayout } from './StepLayout'
import { useChecks } from './useChecks'

/** What the checks came to, for the Ready step's summary. */
export type ChecksOutcome = 'passed' | 'failed' | null

/**
 * Step 5: the CAN probe and the saved workcell's readiness check, the cameras opened and closed again, the headset's
 * own checks, and what only the operator can check. Nothing here moves the robot.
 */
export function HardwareChecks({
  robot,
  saved,
  mode,
  onBack,
  onOutcome,
  onNext,
}: {
  robot: RobotStatus | undefined
  saved: WorkcellWire | null
  mode: Mode | null
  onBack: () => void
  /** Told what each run came to once it is done, so the guide says what the list shows. */
  onOutcome: (outcome: 'passed' | 'failed') => void
  onNext: () => void
}) {
  const [run, setRun] = useState(0)
  const { rows, headset } = useChecks(run, robot, saved, mode)
  const summary = summaryOf(rows)
  const [ticked, setTicked] = useState<Record<string, boolean>>({})
  const manual = (mechOf(mode?.robot) ?? MECH_ROBOTS[0]!).manual
  const outcome: ChecksOutcome = summary.done ? (summary.anyFail ? 'failed' : 'passed') : null
  useEffect(() => {
    if (outcome !== null) onOutcome(outcome)
  }, [outcome, onOutcome])

  return (
    <StepLayout
      title={`Check your ${mode?.robotLabel ?? 'robot'}`}
      lead="The Devbox checks the CAN buses, every motor of the workcell, its cameras and the headset."
      aside={<span className="text-[15px] font-semibold whitespace-nowrap">{summary.text}</span>}
      onBack={onBack}
      actions={
        <>
          {(summary.anyFail || !summary.done) && (
            <Button variant="quiet" size="md" className="h-13 px-5.5 text-base font-medium" onClick={onNext}>
              Continue anyway
            </Button>
          )}
          {summary.done && summary.anyFail ? (
            <NextButton
              variant="primary"
              label="Re-run checks"
              icon={<RefreshCw className="size-4.5" />}
              onClick={() => setRun((count) => count + 1)}
            />
          ) : (
            <NextButton label={summary.done ? 'Continue' : 'Checking…'} disabled={!summary.done} onClick={onNext} />
          )}
        </>
      }
    >
      <CheckList rows={rows} headset={headset} />
      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold text-muted">Check by hand</h3>
        <div className="grid grid-cols-3 gap-2.5">
          {manual.map((item) => {
            const checked = ticked[item.id] === true
            return (
              <button
                key={item.id}
                type="button"
                role="checkbox"
                aria-checked={checked}
                onClick={() => setTicked((was) => ({ ...was, [item.id]: !checked }))}
                className={cn(
                  'flex min-h-23 cursor-pointer items-start gap-3 rounded-md border-2 p-3.5 text-left',
                  checked ? 'border-ink bg-card' : 'border-surface bg-surface'
                )}
              >
                <span
                  className={cn(
                    'mt-0.5 flex size-5.5 shrink-0 items-center justify-center rounded-[6px] border-2',
                    checked ? 'border-ink bg-ink text-white' : 'border-faint bg-card'
                  )}
                >
                  {checked && <Check className="size-3.5" />}
                </span>
                <span className="flex flex-col gap-1">
                  <span className="text-[15px] font-semibold">{item.label}</span>
                  <span className="text-[13px] leading-[18px] text-muted">{item.detail}</span>
                </span>
              </button>
            )
          })}
        </div>
      </section>
    </StepLayout>
  )
}
