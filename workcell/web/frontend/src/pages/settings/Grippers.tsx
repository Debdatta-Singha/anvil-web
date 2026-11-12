import { LoaderCircle } from 'lucide-react'
import { useState } from 'react'

import { call, client } from '@/api/client'
import { externalGripperOf, type ArmWire, type ExternalGripper, type WorkcellWire } from '@/api/workcell'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Card, CardLabel } from '@/components/ui/Card'
import { Switch } from '@/components/ui/Switch'
import { useAction } from '@/lib/useAction'
import { cn } from '@/lib/utils'

import { armLabel } from '../robot-info/data'
import { NumberField } from './NumberField'

/** One follower's gripper as the card edits it: whether it is external, its CAN IDs as typed, and its weight. */
interface Draft {
  external: boolean
  ids: string
  massKg: number
}

function draftOf(arm: ArmWire): Draft {
  const external = externalGripperOf(arm)
  return {
    external: external !== null,
    ids: (external?.can_ids ?? []).map((id) => `0x${id.toString(16)}`).join(', '),
    massKg: external?.inertial.mass_kg ?? 0,
  }
}

/** The IDs typed, in hex like `0x30` or decimal, apart by commas or spaces; a message naming the first that is not one. */
function parseIds(typed: string): number[] | string {
  const ids: number[] = []
  for (const token of typed.split(/[\s,]+/).filter(Boolean)) {
    const id = Number(token)
    if (!Number.isInteger(id) || id < 0) return `“${token}” is not a CAN ID; write each in hex, like 0x30, or decimal`
    ids.push(id)
  }
  return ids
}

/** The gripper the stack drives for `arm`: the saved one where it drives one, else the one its preset ships. */
function drivenGripper(arm: ArmWire, shipped: WorkcellWire | undefined): unknown {
  if (externalGripperOf(arm) === null) return arm.description.gripper
  return shipped?.robot.arms.find((candidate) => candidate.name === arm.name)?.description.gripper
}

/**
 * Each follower's gripper: the one its model ships with, or an external one the customer's own code drives on the
 * arm's bus. An external gripper takes no actuator and no part of the robot's URDF; the arm ends at its hand, which
 * carries the gripper's weight, and the CAN IDs named are refused where they are any the arm's motors use. Saved into
 * the workcell, so the robot comes up with it on the next Activate.
 */
export function Grippers({
  saved,
  shipped,
  onSaved,
}: {
  saved: WorkcellWire
  /** The preset this workcell's mode comes from, whose grippers an arm goes back to. */
  shipped: WorkcellWire | undefined
  onSaved: () => void
}) {
  const followers = saved.robot.arms.filter((arm) => arm.role === 'follower')
  // Edits are against the workcell as it was read, so one read again, after a save or from elsewhere, starts afresh.
  const [edited, setEdited] = useState<{ against: WorkcellWire; drafts: Record<string, Draft> } | null>(null)
  const drafts = edited?.against === saved ? edited.drafts : {}
  const save = useAction()
  const draftFor = (arm: ArmWire) => drafts[arm.name] ?? draftOf(arm)
  const edit = (arm: ArmWire, change: Partial<Draft>) =>
    setEdited({ against: saved, drafts: { ...drafts, [arm.name]: { ...draftFor(arm), ...change } } })
  const unchanged = followers.every((arm) => JSON.stringify(draftFor(arm)) === JSON.stringify(draftOf(arm)))
  const refused = followers.flatMap((arm) => {
    const parsed = draftFor(arm).external ? parseIds(draftFor(arm).ids) : []
    return typeof parsed === 'string' ? [`${armLabel(saved, arm.name)}: ${parsed}`] : []
  })

  function gripperOf(arm: ArmWire): unknown {
    const draft = draftFor(arm)
    if (!draft.external) return drivenGripper(arm, shipped)
    const kept = externalGripperOf(arm)
    const external: ExternalGripper = {
      can_ids: parseIds(draft.ids) as number[],
      inertial: {
        com_m: [0, 0, 0],
        inertia_kgm2: [0, 0, 0, 0, 0, 0],
        ...kept?.inertial,
        mass_kg: draft.massKg,
      },
    }
    return { external }
  }

  async function run() {
    const arms = saved.robot.arms.map((arm) =>
      arm.role === 'follower' ? { ...arm, description: { ...arm.description, gripper: gripperOf(arm) } } : arm
    )
    // The drafts stay until the saved workcell is read again, so the card shows what was saved meanwhile.
    const done = await save.run('save', () =>
      call(client.PUT('/api/v1/workcell', { body: { ...saved, robot: { ...saved.robot, arms } } }))
    )
    if (done) onSaved()
  }

  return (
    <Card className="gap-3">
      <CardLabel>Grippers</CardLabel>
      <div className="flex flex-col divide-y divide-line">
        {followers.map((arm) => {
          const draft = draftFor(arm)
          const driven = drivenGripper(arm, shipped) as { family?: string; version?: number } | undefined
          return (
            <div key={arm.name} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5">
              <span className="w-28 font-semibold">{armLabel(saved, arm.name)}</span>
              <label className="flex items-center gap-2 text-sm">
                <Switch
                  checked={draft.external}
                  // Until the presets are read, an external gripper has nothing to go back to.
                  disabled={driven === undefined}
                  onCheckedChange={(external) => edit(arm, { external })}
                  aria-label={`${armLabel(saved, arm.name)} carries an external gripper`}
                />
                <span className="w-40">
                  {draft.external
                    ? 'External'
                    : driven?.family
                      ? `${driven.family} v${driven.version}`
                      : 'The shipped gripper'}
                </span>
              </label>
              <label className={cn('flex items-center gap-2 text-sm', !draft.external && 'text-muted')}>
                CAN IDs
                <input
                  type="text"
                  aria-label={`${armLabel(saved, arm.name)} external gripper CAN IDs`}
                  placeholder="0x30, 0x31"
                  disabled={!draft.external}
                  value={draft.ids}
                  onChange={(event) => edit(arm, { ids: event.target.value })}
                  className="h-11 w-40 rounded-sm border border-line-strong bg-card px-2.5 font-mono text-sm outline-none focus-visible:border-ink disabled:cursor-not-allowed disabled:bg-surface disabled:text-muted"
                />
              </label>
              <label className={cn('flex items-center gap-2 text-sm', !draft.external && 'text-muted')}>
                Weight, kg
                <NumberField
                  label={`${armLabel(saved, arm.name)} external gripper weight, kg`}
                  value={draft.massKg}
                  disabled={!draft.external}
                  onCommit={(massKg) => edit(arm, { massKg })}
                  className="w-24"
                />
              </label>
            </div>
          )
        })}
      </div>
      <p className="text-[13px] leading-[18px] text-muted">
        An external gripper is one your own code drives, on the arm&apos;s CAN bus. The robot then drives no gripper on
        that arm: it ends at the hand, which carries the weight you give, and refuses CAN IDs any of the arm&apos;s
        motors use. It is kept when the robot or its ports change, and the robot comes up with it on the next Activate.
      </p>
      {refused.map((message) => (
        <p key={message} className="text-[13px] text-bad-ink">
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
        {save.pending !== null && <LoaderCircle className="animate-spin" />}
        {unchanged ? 'Saved' : 'Save'}
      </Button>
    </Card>
  )
}
