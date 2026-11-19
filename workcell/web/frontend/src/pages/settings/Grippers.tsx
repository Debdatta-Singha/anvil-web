import { useState } from 'react'

import {
  externalGripperOf,
  updateWorkcell,
  type ArmWire,
  type ExternalGripper,
  type WorkcellWire,
} from '@/api/workcell'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Card, CardLabel } from '@/components/ui/Card'
import { Spinner } from '@/components/ui/Spinner'
import { useAction } from '@/lib/useAction'

import { armLabel } from '../robot-info/data'
import { NumberField } from './NumberField'

/** One follower's external gripper as the card edits it: its CAN IDs as typed, and its weight. */
interface Draft {
  ids: string
  massKg: number
}

function draftOf(gripper: ExternalGripper): Draft {
  return { ids: gripper.can_ids.map((id) => `0x${id.toString(16)}`).join(', '), massKg: gripper.inertial.mass_kg }
}

/** The IDs typed, in hex like `0x30` or decimal, apart by commas or spaces; a message naming the first that is not one. */
function parseIds(typed: string): number[] | string {
  const ids: number[] = []
  for (const token of typed.split(/[\s,]+/).filter(Boolean)) {
    // Hex or decimal digits only: Number() would also take 1e2 or 0b11.
    const id = /^(0x[0-9a-f]+|\d+)$/i.test(token) ? Number(token) : Number.NaN
    if (!Number.isInteger(id) || id < 0) return `“${token}” is not a CAN ID; write each in hex, like 0x30, or decimal`
    ids.push(id)
  }
  return ids
}

/**
 * The external gripper on each follower, where the robot's gripper choice is External: what the arm ends in is the
 * customer's own, a dexterous hand say, driven by their code. The arm carries its weight, and the CAN IDs it answers
 * on, if it shares the arm's bus, are kept clear of the arm's own motors. Saved into the workcell. Nothing while the
 * arms keep the gripper they ship with.
 */
export function Grippers({ saved, onSaved }: { saved: WorkcellWire; onSaved: () => void }) {
  const external = saved.robot.arms.flatMap((arm) => {
    const gripper = arm.role === 'follower' ? externalGripperOf(arm) : null
    return gripper ? [{ arm, gripper }] : []
  })
  // Edits are against the workcell as it was read, so one read again, after a save or from elsewhere, starts afresh.
  const [edited, setEdited] = useState<{ against: WorkcellWire; drafts: Record<string, Draft> } | null>(null)
  const drafts = edited?.against === saved ? edited.drafts : {}
  const save = useAction()
  if (external.length === 0) return null

  const draftFor = (arm: ArmWire, gripper: ExternalGripper) => drafts[arm.name] ?? draftOf(gripper)
  const edit = (arm: ArmWire, gripper: ExternalGripper, change: Partial<Draft>) =>
    setEdited({ against: saved, drafts: { ...drafts, [arm.name]: { ...draftFor(arm, gripper), ...change } } })
  const unchanged = external.every(
    ({ arm, gripper }) => JSON.stringify(draftFor(arm, gripper)) === JSON.stringify(draftOf(gripper))
  )
  const refused = external.flatMap(({ arm, gripper }) => {
    const parsed = parseIds(draftFor(arm, gripper).ids)
    return typeof parsed === 'string' ? [`${armLabel(saved, arm.name)}: ${parsed}`] : []
  })

  async function run() {
    const withDrafts = (now: WorkcellWire) => {
      const arms = now.robot.arms.map((arm) => {
        const gripper = arm.role === 'follower' ? externalGripperOf(arm) : null
        const draft = drafts[arm.name]
        if (gripper === null || draft === undefined) return arm
        const changed: ExternalGripper = {
          can_ids: parseIds(draft.ids) as number[],
          inertial: { ...gripper.inertial, mass_kg: draft.massKg },
        }
        return { ...arm, description: { ...arm.description, gripper: { external: changed } } }
      })
      return { ...now, robot: { ...now.robot, arms } }
    }
    // The drafts stay until the saved workcell is read again, so the card shows what was saved meanwhile.
    const done = await save.run('save', () => updateWorkcell(withDrafts))
    if (done) onSaved()
  }

  return (
    <Card className="gap-3">
      <div className="flex flex-col gap-1">
        <CardLabel>External gripper</CardLabel>
        <p className="max-w-150 text-sm leading-5 text-muted">
          Your own end effector, driven by your code. Give its weight, and its CAN IDs if it shares the arm&apos;s CAN
          interface.
        </p>
      </div>
      <div className="flex flex-col divide-y divide-line">
        {external.map(({ arm, gripper }) => {
          const draft = draftFor(arm, gripper)
          return (
            <div key={arm.name} className="flex flex-wrap items-center gap-x-5 gap-y-2 py-2.5">
              <span className="w-28 font-semibold">{armLabel(saved, arm.name)}</span>
              <label className="flex items-center gap-2 text-sm">
                Weight, kg
                <NumberField
                  label={`${armLabel(saved, arm.name)} external gripper weight, kg`}
                  value={draft.massKg}
                  onCommit={(massKg) => edit(arm, gripper, { massKg })}
                  className="w-24"
                />
              </label>
              <label className="flex items-center gap-2 text-sm">
                CAN IDs
                <input
                  type="text"
                  aria-label={`${armLabel(saved, arm.name)} external gripper CAN IDs`}
                  placeholder="None, or 0x30, 0x31"
                  value={draft.ids}
                  onChange={(event) => edit(arm, gripper, { ids: event.target.value })}
                  className="h-11 w-44 rounded-sm border border-line-strong bg-card px-2.5 font-mono text-sm outline-none focus-visible:border-ink"
                />
              </label>
            </div>
          )
        })}
      </div>
      {refused.map((message) => (
        <p key={message} className="text-[13px] text-warn">
          {message}
        </p>
      ))}
      <ErrorNote error={save.error} />
      <Button
        variant="dark"
        size="md"
        className="self-end"
        disabled={unchanged || refused.length > 0 || save.pending !== null}
        onClick={() => void run()}
      >
        {save.pending !== null && <Spinner />}
        {unchanged ? 'Saved' : 'Save'}
      </Button>
    </Card>
  )
}
