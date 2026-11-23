import { Check, RotateCcw, Save, Undo2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'

import { call, client, type RobotStatus } from '@/api/client'
import { useEventLog } from '@/api/robot'
import {
  changedCount,
  CONTROLLER_USES,
  controllerLabel,
  jointNames,
  readField,
  savedControllers,
  savedTuning,
  STARTING_POINTS,
  startingFrom,
  settingsPatch,
  savedWith,
  topSpeeds,
  withField,
  withRestPosture,
  type ArmTuning,
  type ControllerSettings,
  type TuningField,
  GRIPPER_FIELDS,
} from '@/api/tuning'
import { updateWorkcell, type WorkcellWire } from '@/api/workcell'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Card, CardLabel } from '@/components/ui/Card'
import { InfoTip } from '@/components/ui/InfoTip'
import { Spinner } from '@/components/ui/Spinner'
import { useAction } from '@/lib/useAction'
import { cn } from '@/lib/utils'

import { armLabel } from '../robot-info/data'
import { NoWorkcell } from './NoWorkcell'
import { NumberField } from './NumberField'
import { Profiles } from './Profiles'
import { jointLabel } from '@/pages/control/glance'

/** Whether the robot has a loop whose controllers take settings. */
function isLive(robot: RobotStatus | undefined): boolean {
  return robot?.phase === 'up' || robot?.phase === 'homing'
}

// What the IK rest posture is, said behind the info dot beside its column.
const REST_HELP =
  "The posture IK leans each arm toward once the gripper is placed: where its elbow swings. While the clutch is held, the arm leans toward it within a second, as far as the gripper's pose allows."

const JOINT_GROUPS: {
  label: string
  columns: { key: 'kp' | 'kd' | 'scale' | 'offset_nm' | 'max_dps' | 'rest_deg'; label: string; unit: string }[]
}[] = [
  {
    label: 'Gains',
    columns: [
      { key: 'kp', label: 'kp', unit: 'N·m/rad' },
      { key: 'kd', label: 'kd', unit: 'N·m·s/rad' },
    ],
  },
  {
    label: 'Gravity',
    columns: [
      { key: 'scale', label: 'Scale', unit: '×' },
      { key: 'offset_nm', label: 'Offset', unit: 'N·m' },
    ],
  },
  {
    label: 'Speed',
    columns: [{ key: 'max_dps', label: 'Max', unit: '°/s' }],
  },
  {
    label: 'IK',
    columns: [{ key: 'rest_deg', label: 'Rest', unit: '°' }],
  },
]

/**
 * Controller tuning: every arm's joint gains, gravity corrections and speeds, its tool frame's speed and its gripper's
 * gains, for each controller the robot
 * holds, retuned live through `PATCH /controllers/{c}/settings`, reset to what it came up with, saved into the
 * workcell for the next Activate, and kept as named profiles to switch between. With the robot down it shows what the
 * saved workcell will start with.
 */
export function Tuning({
  robot,
  saved,
  onSaved,
}: {
  robot: RobotStatus | undefined
  saved: WorkcellWire | null | undefined
  onSaved: () => void
}) {
  const live = isLive(robot)
  const upSince = live ? robot?.up_since : null
  const [chosen, setChosen] = useState<string | null>(null)
  const action = useAction()

  const controllers = useMemo(() => {
    if (live) return robot?.controllers ?? []
    return saved ? savedControllers(saved) : []
  }, [live, robot?.controllers, saved])
  const controller =
    chosen !== null && controllers.includes(chosen) ? chosen : (robot?.active ?? controllers[0] ?? null)

  // What was read, edited and saved belongs to one controller of one bring-up, which builds the controllers anew:
  // each is kept with the key it was for, and reads as nothing under another.
  const key = `${controller ?? ''}|${upSince ?? ''}`
  const [read, setRead] = useState<{ key: string; settings: ControllerSettings } | null>(null)
  const [edited, setEdited] = useState<{ key: string; tuning: (ArmTuning | null)[] } | null>(null)
  const [noted, setNoted] = useState<{ key: string; note: string } | null>(null)
  const [loadError, setLoadError] = useState<unknown>(null)
  const settings = read?.key === key ? read.settings : null
  const draft = edited?.key === key ? edited.tuning : null
  const savedNote = noted?.key === key ? noted.note : null
  const setSettings = (next: ControllerSettings) => setRead({ key, settings: next })
  const setDraft = (next: (ArmTuning | null)[] | null) => setEdited(next === null ? null : { key, tuning: next })
  const setSavedNote = (note: string | null) => setNoted(note === null ? null : { key, note })

  const load = useCallback(() => {
    if (!live || controller === null) return
    call(client.GET('/api/v1/controllers/{controller}/settings', { params: { path: { controller } } })).then(
      (reply) => {
        setRead({ key, settings: reply })
        setLoadError(null)
      },
      (refused: unknown) => setLoadError(refused)
    )
  }, [live, controller, key])
  useEffect(load, [load])

  // Retuned from elsewhere, another page or another operator: read it again unless this page has edits of its own.
  const lastSettingsEvent = useEventLog().find((event) => event.kind === 'settings')
  useEffect(() => {
    if (lastSettingsEvent !== undefined && draft === null) load()
    // Only a new event asks again; an edit starting or ending does not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastSettingsEvent])

  const current = live
    ? settings && withRestPosture(settings)
    : saved && controller
      ? savedTuning(saved, controller)
      : null
  const shown = draft ?? current
  const changes = current && draft ? changedCount(current, draft) : 0

  // A gain past its ceiling is refused here, as Apply would refuse it: the ceiling comes with the robot's bring-up.
  const [pastCeiling, setPastCeiling] = useState<string | null>(null)
  const edit = (armIndex: number, field: TuningField, value: number) => {
    if (current === null) return
    setSavedNote(null)
    const guards = (draft ?? current)[armIndex]?.guards
    const gain = 'joint' in field && (field.key === 'kp' || field.key === 'kd') ? field.key : null
    const ceiling = gain === null || !('joint' in field) ? undefined : guards?.[`max_${gain}`]?.[field.joint]
    if (ceiling !== undefined && value > ceiling) {
      setPastCeiling(
        `${value} is past this ${gain}'s ceiling of ${ceiling}, the most the tick lets it be, set from the gains the robot was activated with; keep it at or under that.`
      )
      return
    }
    setPastCeiling(null)
    setDraft(withField(draft ?? current, armIndex, field, value))
  }

  const apply = async () => {
    if (controller === null || draft === null || settings === null) return
    await action.run('apply', async () => {
      const reply = await call(
        client.PATCH('/api/v1/controllers/{controller}/settings', {
          params: { path: { controller } },
          body: settingsPatch(draft, settings),
        })
      )
      setSettings(reply)
      setDraft(null)
    })
  }

  if (saved === null) {
    return <NoWorkcell />
  }

  return (
    <div className="flex flex-col gap-4">
      <Card className="gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-1">
            <CardLabel>Controller</CardLabel>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Controller">
              {controllers.map((name) => (
                <button
                  key={name}
                  type="button"
                  role="radio"
                  aria-checked={name === controller}
                  disabled={changes > 0 && name !== controller}
                  title={changes > 0 && name !== controller ? 'Apply or discard the changes first' : undefined}
                  onClick={() => setChosen(name)}
                  className={cn(
                    'flex h-11 cursor-pointer items-center gap-2 rounded-sm px-3.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-40',
                    name === controller ? 'bg-ink text-white' : 'bg-surface text-ink hover:bg-surface-2'
                  )}
                >
                  {controllerLabel(name)}
                  {live && robot?.active === name && (
                    <span className="rounded-[6px] bg-accent px-1.5 py-0.5 text-[11px] font-bold text-ink">ACTIVE</span>
                  )}
                </button>
              ))}
            </div>
          </div>
          {!live && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="quiet"
                size="sm"
                disabled={changes === 0 || action.pending !== null}
                onClick={() => setDraft(null)}
              >
                <Undo2 className="size-4" />
                Discard
              </Button>
              <Button
                variant="dark"
                size="sm"
                disabled={changes === 0 || controller === null || !saved || action.pending !== null}
                onClick={() =>
                  controller &&
                  saved &&
                  draft &&
                  action.run('save', async () => {
                    await updateWorkcell((now) => savedWith(now, controller, draft))
                    setDraft(null)
                    setSavedNote(
                      `Saved: the next Activate starts the ${controllerLabel(controller).toLowerCase()} controller with these.`
                    )
                    onSaved()
                  })
                }
              >
                {action.pending === 'save' ? <Spinner className="size-4" /> : <Save className="size-4" />}
                Save{changes > 0 ? ` ${changes} ${changes === 1 ? 'change' : 'changes'}` : ''} to workcell
              </Button>
            </div>
          )}
          {live && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="quiet"
                size="sm"
                disabled={changes === 0 || action.pending !== null}
                onClick={() => setDraft(null)}
              >
                <Undo2 className="size-4" />
                Discard
              </Button>
              <Button variant="primary" size="sm" disabled={changes === 0 || action.pending !== null} onClick={apply}>
                {action.pending === 'apply' ? <Spinner className="size-4" /> : <Check className="size-4" />}
                Apply{changes > 0 ? ` ${changes} ${changes === 1 ? 'change' : 'changes'}` : ''}
              </Button>
              <Button
                variant="quiet"
                size="sm"
                disabled={controller === null || action.pending !== null}
                title="Back to the settings this controller had when the robot was activated"
                onClick={() =>
                  controller &&
                  action.run('reset', async () => {
                    const reply = await call(
                      client.POST('/api/v1/controllers/{controller}/settings/reset', {
                        params: { path: { controller } },
                      })
                    )
                    setSettings(reply)
                    setDraft(null)
                  })
                }
              >
                {action.pending === 'reset' ? <Spinner className="size-4" /> : <RotateCcw className="size-4" />}
                Reset
              </Button>
              <Button
                variant="dark"
                size="sm"
                disabled={controller === null || changes > 0 || action.pending !== null}
                title={
                  changes > 0 ? 'Apply or discard the changes first: Save keeps what the controller runs' : undefined
                }
                onClick={() =>
                  controller &&
                  action.run('save', async () => {
                    await call(
                      client.POST('/api/v1/controllers/{controller}/settings/save', {
                        params: { path: { controller } },
                      })
                    )
                    setSavedNote(
                      `Saved: the next Activate starts the ${controllerLabel(controller).toLowerCase()} controller with these.`
                    )
                    onSaved()
                  })
                }
              >
                {action.pending === 'save' ? <Spinner className="size-4" /> : <Save className="size-4" />}
                Save to workcell
              </Button>
            </div>
          )}
        </div>
        <p className="max-w-[110ch] text-sm leading-5 text-muted">
          {controller !== null && CONTROLLER_USES[controller] ? `${CONTROLLER_USES[controller]} ` : ''}
          {live
            ? 'Apply tries changes on the robot now; Save to workcell keeps them for every Activate.'
            : 'What the robot starts with. Change it here, or Activate to try changes on the robot first.'}
        </p>
        {current !== null && saved && controller !== null && (
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Start from">
            <span className="text-sm font-semibold">Start from</span>
            {STARTING_POINTS.map((point) => (
              <Button
                key={point.id}
                variant="quiet"
                size="sm"
                title={point.about}
                disabled={action.pending !== null}
                onClick={() => {
                  setSavedNote(null)
                  setPastCeiling(null)
                  setDraft(startingFrom(current, savedTuning(saved, controller), point))
                }}
              >
                {point.label}
              </Button>
            ))}
            <span className="text-sm text-muted">
              Fills in the gains and grip below from the workcell’s tuning, softer or stiffer. Change any of it, then{' '}
              {live ? 'Apply, and save it as a preset to keep it.' : 'Save to workcell.'}
            </span>
          </div>
        )}
        {savedNote && (
          <p className="flex items-center gap-2 text-sm font-medium text-ok-ink">
            <Check className="size-4" />
            {savedNote}
          </p>
        )}
        {pastCeiling !== null && <p className="text-sm text-warn">{pastCeiling}</p>}
        <ErrorNote error={action.error ?? loadError} />
      </Card>
      {controller !== null && (
        <Profiles
          key={controller}
          controller={controller}
          live={live}
          blocked={
            changes > 0
              ? 'Apply or discard the changes first: a profile is switched to, and saved from, what the controller runs'
              : action.pending !== null
                ? 'Wait for the call under way'
                : null
          }
          onApplied={() => {
            setDraft(null)
            load()
          }}
        />
      )}
      {shown === null && live && loadError === null && <p className="px-1 text-muted">Reading the settings…</p>}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,560px),1fr))] gap-4">
        {shown?.map((arm, armIndex) =>
          arm === null ? null : (
            <ArmCard
              key={armIndex}
              title={saved ? armLabel(saved, saved.robot.arms[armIndex]?.name ?? '') : `Arm ${armIndex + 1}`}
              arm={arm}
              leader={saved?.robot.arms[armIndex]?.role === 'leader'}
              before={current?.[armIndex] ?? null}
              names={jointNames(saved, armIndex, arm.joints.length)}
              tops={topSpeeds(saved, armIndex, arm.joints.length)}
              editable={action.pending === null}
              onEdit={(field, value) => edit(armIndex, field, value)}
            />
          )
        )}
      </div>
    </div>
  )
}

// The gripper's motor gains, set apart from its grip settings: a last resort, where the grip settings are the first.
const MOTOR_GAINS = new Set(['kp', 'kd'])

function ArmCard({
  title,
  arm,
  leader,
  before,
  names,
  tops,
  editable,
  onEdit,
}: {
  title: string
  arm: ArmTuning
  /** A leader arm, whose handle is held by hand: no tool frame to speed, no gripper to tune. */
  leader: boolean
  before: ArmTuning | null
  names: string[]
  tops: (number | undefined)[]
  editable: boolean
  onEdit: (field: TuningField, value: number) => void
}) {
  const changed = (field: TuningField) => before !== null && readField(before, field) !== readField(arm, field)
  // The IK group only where the controller solves IK for an arm with a joint to spare, whose elbow can swing.
  const groups = JOINT_GROUPS.filter(
    (group) => group.label !== 'IK' || (arm.rest_deg !== undefined && arm.joints.length > 6)
  )
  const columns = groups.flatMap((group) => group.columns)
  const gripperField = (entry: (typeof GRIPPER_FIELDS)[number]) => {
    const field: TuningField = { gripper: entry.key }
    return (
      <div key={entry.key} className="flex flex-col gap-1">
        <span className="flex items-center gap-1 text-[13px] font-semibold whitespace-nowrap">
          {entry.label} <span className="font-normal text-muted">{entry.unit}</span>
          <InfoTip>{entry.help}</InfoTip>
        </span>
        <NumberField
          label={`gripper ${entry.label}`}
          value={readField(arm, field)}
          changed={changed(field)}
          disabled={!editable}
          onCommit={(value) => onEdit(field, value)}
        />
      </div>
    )
  }
  return (
    <Card className="gap-4">
      <span className="text-lg font-semibold">{title}</span>
      <table className="w-full table-fixed border-separate border-spacing-x-1.5 border-spacing-y-1 text-sm">
        <colgroup>
          <col className="w-[4.5rem]" />
          {columns.map((column) => (
            <col key={column.key} />
          ))}
        </colgroup>
        <thead>
          <tr className="text-[13px] text-muted">
            <th />
            {groups.map((group) => (
              <th
                key={group.label}
                colSpan={group.columns.length}
                className="border-b border-line pb-1 text-center font-semibold text-ink"
              >
                <span className="inline-flex items-center gap-1">
                  {group.label}
                  {group.label === 'IK' && <InfoTip>{REST_HELP}</InfoTip>}
                </span>
              </th>
            ))}
          </tr>
          <tr className="text-[13px] text-muted">
            <th className="text-left font-semibold">Joint</th>
            {columns.map((column) => (
              <th key={column.key} className="text-right font-semibold whitespace-nowrap">
                {column.label} <span className="font-normal">{column.unit}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {arm.joints.map((_, joint) => (
            <tr key={joint}>
              <td className="truncate font-mono text-[13px]" title={names[joint]}>
                {jointLabel(names[joint] ?? '')}
              </td>
              {columns.map((column) => {
                const field: TuningField = { joint, key: column.key }
                const ceiling =
                  column.key === 'kp'
                    ? arm.guards?.max_kp?.[joint]
                    : column.key === 'kd'
                      ? arm.guards?.max_kd?.[joint]
                      : column.key === 'max_dps'
                        ? tops[joint]
                        : undefined
                const capped = ceiling !== undefined && Number.isFinite(ceiling)
                return (
                  <td key={column.key} className="relative">
                    <NumberField
                      label={`${names[joint]} ${column.label}`}
                      value={readField(arm, field)}
                      changed={changed(field)}
                      disabled={!editable}
                      onCommit={(value) => onEdit(field, value)}
                      className={capped ? 'pl-14' : undefined}
                    />
                    {capped && (
                      <span
                        className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[11px] text-subtle"
                        title={
                          column.key === 'max_dps'
                            ? "The joint's top speed, the most this may be"
                            : 'The ceiling the tick clamps this gain to'
                        }
                      >
                        ≤ {ceiling}
                      </span>
                    )}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {!leader && (
        <label className="flex items-center justify-between gap-3 border-t border-line pt-3">
          <span className="flex flex-col gap-0.5">
            <span className="text-[13px] font-semibold text-ink">
              Tool frame max speed <span className="font-normal text-muted">m/s</span>
            </span>
            <span className="text-[11px] leading-4 text-subtle">
              The fastest the gripper&rsquo;s tool frame moves, however the joints get it there.
            </span>
          </span>
          <NumberField
            label="Tool frame max speed"
            className="w-28 shrink-0"
            value={readField(arm, { speed: 'tcp_max_mps' })}
            changed={changed({ speed: 'tcp_max_mps' })}
            disabled={!editable}
            onCommit={(value) => onEdit({ speed: 'tcp_max_mps' }, value)}
          />
        </label>
      )}
      {!leader && arm.gripper !== null && (
        <div className="flex flex-col gap-2 border-t border-line pt-3">
          <span className="text-[13px] font-semibold text-ink">Gripper</span>
          <div className="grid grid-cols-2 gap-x-3 gap-y-2.5 sm:grid-cols-4">
            {GRIPPER_FIELDS.filter((entry) => !MOTOR_GAINS.has(entry.key)).map((entry) => gripperField(entry))}
          </div>
          <div className="mt-1 flex flex-col gap-2 rounded-md border border-dashed border-line-strong bg-surface/50 px-3 py-2.5">
            <span className="flex items-center gap-1.5 text-[12px] font-semibold tracking-wide text-muted uppercase">
              Motor gains
              <InfoTip>
                The gripper motor&rsquo;s own gains. The defaults suit nearly every gripper: change the settings above
                first, and these only as a last resort.
              </InfoTip>
            </span>
            <div className="grid grid-cols-2 gap-x-3 gap-y-2.5 sm:grid-cols-4">
              {GRIPPER_FIELDS.filter((entry) => MOTOR_GAINS.has(entry.key)).map((entry) => gripperField(entry))}
            </div>
          </div>
        </div>
      )}
    </Card>
  )
}
