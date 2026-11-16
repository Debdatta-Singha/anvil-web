import type { RobotStatus } from '@/api/client'
import { externalGripperOf, robotName, type Mode, type WorkcellWire } from '@/api/workcell'
import { Spinner } from '@/components/ui/Spinner'
import { useHealth } from '@/health/context'
import { Button } from '@/components/ui/Button'
import { Card, CardLabel } from '@/components/ui/Card'
import { portOf } from '@/pages/mode/armLinks'
import { ControlLabel } from '@/pages/mode/ControlLabel'
import { RobotEditor } from '@/pages/mode/RobotEditor'

import { armLabel } from '../robot-info/data'
import { Grippers } from './Grippers'

/** The robot: the mode it is, changing it and its interfaces, its arms, and an external gripper's details. */
export function Arms({
  robot,
  saved,
  onSaved,
}: {
  robot: RobotStatus | undefined
  saved: WorkcellWire | null | undefined
  onSaved: () => void
}) {
  const { mode, hardware, sim } = useHealth().glance

  if (saved === null) return <ChangeRobot robot={robot} saved={null} mode={null} onSaved={onSaved} />
  if (saved === undefined || mode === null) return <p className="px-1 text-muted">Reading the saved workcell…</p>

  return (
    <div className="flex flex-col gap-4">
      <Card className="flex-row flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <CardLabel>Robot</CardLabel>
          <span className="text-2xl font-semibold tracking-[-0.01em]">{mode.robotLabel}</span>
          <span className="text-sm text-muted">
            <ControlLabel control={mode.control} /> · {mode.robotDescription}
          </span>
        </div>
      </Card>
      <ChangeRobot robot={robot} saved={saved} mode={mode} onSaved={onSaved} />
      <Card className="gap-3">
        <CardLabel>Arms</CardLabel>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead className="text-[13px] text-muted">
              <tr>
                <th className="py-2 pr-3 font-semibold">Arm</th>
                <th className="py-2 pr-3 font-semibold">Name</th>
                <th className="py-2 pr-3 font-semibold">Role</th>
                {!sim && <th className="py-2 pr-3 font-semibold">Port</th>}
                <th className="py-2 pr-3 font-semibold">Model</th>
                <th className="py-2 font-semibold">Motors</th>
              </tr>
            </thead>
            <tbody>
              {saved.robot.arms.map((arm) => {
                const port = portOf(arm, hardware.report)
                return (
                  <tr key={arm.name} className="border-t border-line">
                    <td className="py-2.5 pr-3 font-semibold">{armLabel(saved, arm.name)}</td>
                    <td className="py-2.5 pr-3 font-mono">{arm.name}</td>
                    <td className="py-2.5 pr-3 capitalize">{arm.role}</td>
                    {/* The interface it is on, never the name the preset declares, which says nothing of this machine. */}
                    {!sim && (
                      <td className="py-2.5 pr-3 font-mono">
                        {hardware.report === undefined
                          ? '—'
                          : (port ?? <span className="font-sans text-warn">Not found on this machine</span>)}
                      </td>
                    )}
                    <td className="py-2.5 pr-3 font-mono">
                      {robotName(arm.description.family, arm.description.version)}
                    </td>
                    <td className="py-2.5">
                      {arm.description.joints.length} joints
                      {externalGripperOf(arm) === null ? ' + gripper' : ', external gripper'}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <p className="text-[13px] leading-[18px] text-muted">
          {sim ? 'The arms' : 'The port is the CAN interface the arm runs on. The ports'}, the tuning saved from Tuning
          and the cameras are kept on the machine together, as its workcell.
        </p>
      </Card>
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
