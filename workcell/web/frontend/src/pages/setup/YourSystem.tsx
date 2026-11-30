import { useState } from 'react'

import type { RobotStatus } from '@/api/client'
import type { Mode, WorkcellWire } from '@/api/workcell'
import { CanReading } from '@/pages/mode/CanReading'
import { RobotEditor } from '@/pages/mode/RobotEditor'

import { NextButton, StepLayout } from './StepLayout'

/** Step 2: the robot editor as a step, which saves and goes on, or goes on when nothing changed; saved anyway where the
 * check found something missing, which the operator may fix later. Under the robot, the robot chosen as it should
 * stand, for the operator to check theirs against. */
export function YourSystem({
  robot,
  saved,
  mode,
  onBack,
  onSaved,
  onReload,
}: {
  robot: RobotStatus | undefined
  saved: WorkcellWire | null
  mode: Mode | null
  onBack: () => void
  onSaved: () => void
  /** Reads the saved workcell again, without going on. */
  onReload: () => Promise<unknown>
}) {
  // Bumped once the arms are converted and the workcell read again, so the editor starts over from both as they now are.
  const [survey, setSurvey] = useState(0)
  return (
    <RobotEditor
      key={survey}
      robot={robot}
      saved={saved}
      mode={mode}
      guideLink={false}
      onSaved={onSaved}
      onConverted={() => void onReload().then(() => setSurvey((count) => count + 1))}
    >
      {({ lead, body, save }) => (
        <StepLayout
          title="Robot & control"
          lead={lead || undefined}
          onBack={onBack}
          actions={
            <>
              {/* First in the row and pushing the buttons right, where they stand without it. */}
              {save.reading && <CanReading className="order-first mr-auto" />}
              <NextButton
                label={
                  save.unconfirmed
                    ? 'Confirm the arms to continue'
                    : save.unchanged
                      ? 'Continue'
                      : save.failed || save.silent
                        ? 'Save anyway and continue'
                        : 'Save and continue'
                }
                disabled={save.blocked}
                onClick={save.run}
              />
            </>
          }
        >
          {body}
        </StepLayout>
      )}
    </RobotEditor>
  )
}
