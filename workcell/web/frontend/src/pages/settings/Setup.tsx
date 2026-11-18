import type { RobotStatus } from '@/api/client'
import type { Mode, WorkcellWire } from '@/api/workcell'
import { Spinner } from '@/components/ui/Spinner'
import { useHealth } from '@/health/context'
import { Button } from '@/components/ui/Button'
import { Card, CardLabel } from '@/components/ui/Card'
import { ControlLabel } from '@/pages/mode/ControlLabel'
import { RobotEditor } from '@/pages/mode/RobotEditor'

import { Grippers } from './Grippers'

/** Setup: the robot and how it is controlled, changing either and its ports, and an external gripper's details. */
export function Setup({
  robot,
  saved,
  onSaved,
}: {
  robot: RobotStatus | undefined
  saved: WorkcellWire | null | undefined
  onSaved: () => void
}) {
  const { mode } = useHealth().glance

  if (saved === null) return <ChangeRobot robot={robot} saved={null} mode={null} onSaved={onSaved} />
  if (saved === undefined || mode === null) return <p className="px-1 text-muted">Reading the saved workcell…</p>

  return (
    <div className="flex max-w-5xl flex-col gap-4">
      <Card className="flex-row flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <CardLabel>Robot</CardLabel>
          <span className="text-2xl font-semibold tracking-[-0.01em]">{mode.robotLabel}</span>
          <span className="text-sm text-muted">
            <ControlLabel mode={mode} /> · {mode.robotDescription}
          </span>
        </div>
      </Card>
      <ChangeRobot robot={robot} saved={saved} mode={mode} onSaved={onSaved} />
      <Grippers saved={saved} onSaved={onSaved} />
    </div>
  )
}

/** The robot editor as a card: a robot, how it is driven and the port each arm is on, saved as the workcell. */
function ChangeRobot({
  robot,
  saved,
  mode,
  onSaved,
}: {
  robot: RobotStatus | undefined
  saved: WorkcellWire | null
  mode: Mode | null
  onSaved: () => void
}) {
  return (
    <Card className="gap-3">
      <CardLabel>{saved === null ? 'Choose the robot' : 'Change the robot, its control or its ports'}</CardLabel>
      <RobotEditor robot={robot} saved={saved} mode={mode} guideLink onSaved={onSaved} onConverted={onSaved}>
        {({ lead, body, save }) => (
          <>
            {lead && <p className="text-sm text-muted">{lead}</p>}
            {body}
            <Button
              variant="dark"
              size="md"
              className="self-end"
              disabled={save.blocked || save.unchanged}
              onClick={save.run}
            >
              {save.pending && <Spinner />}
              {save.unchanged
                ? 'Saved'
                : save.checking
                  ? 'Checking…'
                  : save.failed || save.silent
                    ? 'Save anyway'
                    : 'Save'}
            </Button>
          </>
        )}
      </RobotEditor>
    </Card>
  )
}
