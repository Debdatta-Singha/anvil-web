import { LoaderCircle } from 'lucide-react'
import { useMemo } from 'react'

import type { RobotStatus } from '@/api/client'
import { externalGripperOf, presetControl, presets, type Mode, type WorkcellWire } from '@/api/workcell'
import { useHealth } from '@/health/context'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Card, CardLabel } from '@/components/ui/Card'
import { portOf } from '@/pages/mode/armLinks'
import { ControlLabel } from '@/pages/mode/ControlLabel'
import { RobotEditor } from '@/pages/mode/RobotEditor'

import { armLabel, useLoaded } from '../robot-info/data'
import { Grippers } from './Grippers'

/** The robot: the mode it is and the preset that mode comes from, changing it and its ports, and its arms. */
export function Arms({
  robot,
  saved,
  onSaved,
}: {
  robot: RobotStatus | undefined
  saved: WorkcellWire | null | undefined
  onSaved: () => void
}) {
  const shipped = useLoaded(presets)
  const { mode, hardware } = useHealth().glance
  const preset = useMemo(
    () =>
      mode === null
        ? undefined
        : shipped.value?.find(
            (candidate) => candidate.mode.robot === mode.robot && candidate.mode.control === presetControl(mode.control)
          ),
    [mode, shipped.value]
  )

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
            {preset ? (
              <>
                {' '}
                · the mode of preset <span className="font-mono">{preset.name}</span>
              </>
            ) : (
              shipped.value && ' · no preset is this mode'
            )}
          </span>
        </div>
      </Card>
      <ErrorNote error={shipped.error} />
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
                <th className="py-2 pr-3 font-semibold">Port</th>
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
                    <td className="py-2.5 pr-3 font-mono">
                      {hardware.report === undefined
                        ? arm.bus
                        : (port ?? <span className="text-warn">{arm.bus} · not on this box</span>)}
                    </td>
                    <td className="py-2.5 pr-3 font-mono">
                      {arm.description.family} v{arm.description.version}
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
          The port is the CAN interface the arm runs on. The ports, the tuning saved from Tuning and the cameras are
          kept on the box together, as its workcell.
        </p>
      </Card>
      <Grippers saved={saved} shipped={preset?.wire} onSaved={onSaved} />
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
      <RobotEditor robot={robot} saved={saved} mode={mode} guideLink onSaved={onSaved}>
        {({ lead, body, save }) => (
          <>
            {lead && <p className="text-sm text-muted">{lead}</p>}
            {body}
            <Button
              variant={save.failed ? 'danger' : 'dark'}
              size="md"
              className="self-end"
              disabled={save.blocked || save.unchanged}
              onClick={save.run}
            >
              {save.pending && <LoaderCircle className="animate-spin" />}
              {save.unchanged ? 'Saved' : save.checking ? 'Checking…' : save.failed ? 'Save anyway' : 'Save'}
            </Button>
          </>
        )}
      </RobotEditor>
    </Card>
  )
}
