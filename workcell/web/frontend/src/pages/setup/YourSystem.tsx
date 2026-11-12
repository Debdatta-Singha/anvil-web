import { useState } from 'react'

import type { RobotStatus } from '@/api/client'
import type { Mode, WorkcellWire } from '@/api/workcell'
import { RobotEditor } from '@/pages/mode/RobotEditor'

import { NextButton, StepLayout } from './StepLayout'
import { YourBuild } from './YourBuild'

/** Step 2: the robot editor as a step, which saves and goes on, or goes on when nothing changed; never while a motor of
 * an arm does not answer. Under it, the robot chosen as it should stand, for the operator to check theirs against. */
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
    <RobotEditor key={survey} robot={robot} saved={saved} mode={mode} guideLink={false} onSaved={onSaved}>
      {({ lead, body, chosen, save }) => (
        <StepLayout
          title="What are you setting up?"
          lead={lead || undefined}
          onBack={onBack}
          actions={
            <NextButton
              label={save.unchanged ? 'Continue' : save.failed ? 'Save anyway and continue' : 'Save and continue'}
              variant={save.failed && !save.unchanged ? 'danger' : 'dark'}
              disabled={save.blocked || save.silent}
              onClick={save.run}
            />
          }
        >
          {body}
          {chosen && (
            <YourBuild
              chosen={chosen}
              robot={robot}
              apply={save.apply}
              onConverted={() => void onReload().then(() => setSurvey((count) => count + 1))}
            />
          )}
        </StepLayout>
      )}
    </RobotEditor>
  )
}
