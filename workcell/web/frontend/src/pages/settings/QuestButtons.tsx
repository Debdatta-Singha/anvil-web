import { useCallback, useEffect, useState } from 'react'

import { ApiError, call, client, type Schemas } from '@/api/client'
import {
  axisLockName,
  buttonLabel,
  defaultArgument,
  type LockedArms,
  parseAxisLock,
  parseAxisLockBinding,
  parseBinding,
} from '@/api/teleop'
import { loadProfiles, profilesOf, type TuningProfile } from '@/api/tuning'
import type { WorkcellWire } from '@/api/workcell'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Card, CardLabel } from '@/components/ui/Card'
import { Spinner } from '@/components/ui/Spinner'
import { Switch } from '@/components/ui/Switch'
import { useAction } from '@/lib/useAction'
import { usePoll } from '@/lib/usePoll'
import { cn } from '@/lib/utils'

import { useLoaded } from '../robot-info/data'
import { AxisLockPicker, LockSummary } from './AxisLockPicker'
import { NumberField } from './NumberField'
import { type AnnotationPreset, QuestAnnotations } from './QuestAnnotations'
import { type HapticsWire, QuestHaptics } from './QuestHaptics'
import { Empty } from './Tuning'

type View = Schemas['QuestConfigView']

// While the driver is attached a headset button changes the frame, the reach and the toggles, so the page reads again.
const ATTACHED_POLL_MS = 2000
// The controller the headset drives through, whose profiles a button switches between.
const QUEST_CONTROLLER = 'ee_pose'
// The wire carries the hold in nanoseconds; the page shows milliseconds.
const NS_PER_MS = 1_000_000

const loadPresets = () => call(client.GET('/api/v1/annotation-presets'))

// The actions whose argument is a controller: the one recentered on, or switched on or off.
const HAND_VERBS = new Set(['recenter', 'controller_on', 'controller_off', 'toggle_controller'])

/** What the picker calls each action; the binding table names them as `GET /quest/config` lists them. */
const ACTION_TITLES: Record<string, string> = {
  recenter: 'Recenter forward',
  toggle_motion_frame: 'Gripper / world frame',
  scale: 'Multiply reach scale',
  set_scale: 'Set reach scale',
  toggle_velocity: 'Velocity feed-forward',
  toggle_rigid: 'Arms rigid',
  toggle_axis_lock: 'Axis lock',
  rehome: 'Back to the home pose',
  record_start: 'Start recording',
  record_stop: 'Stop recording',
  mark_success: 'Mark success',
  mark_failure: 'Mark failure',
  annotate: 'Pin annotation',
  switch_profile: 'Switch tuning profile',
  controller_on: 'Controller on',
  controller_off: 'Controller off',
  toggle_controller: 'Controller on / off',
}

const FRAMES = [
  {
    id: 'gripper',
    label: 'Gripper',
    help: "A motion along the controller's own axes moves the gripper along its own: once the two have turned apart across a declutch, up is wherever the gripper's matching axis points.",
  },
  {
    id: 'world',
    label: 'World',
    help: "Up, forward and right in the headset's space move the robot up, forward and right, whichever way the gripper faces. Forward is set by a Recenter button.",
  },
] as const

/**
 * The Quest's buttons, motion and haptics: each button's action from the list the SDK offers, the frame motion is
 * read in, the reach, the velocity and rigid toggles, the axis locks, and what the controllers feel and how hard, through
 * `PATCH /quest/config`: taken at once by an attached Quest driver, else kept for its next attach to this arm family.
 */
export function QuestButtons({ saved }: { saved: WorkcellWire | null | undefined }) {
  const [view, setView] = useState<View | null>(null)
  const [loadError, setLoadError] = useState<unknown>(null)
  const action = useAction()
  const profiles = profilesOf(useLoaded(loadProfiles).value, QUEST_CONTROLLER)
  const presets = useLoaded(loadPresets)

  const load = useCallback(() => {
    call(client.GET('/api/v1/quest/config')).then(
      (read) => {
        setView(read)
        setLoadError(null)
      },
      (refused: unknown) => setLoadError(refused)
    )
  }, [])
  useEffect(load, [load, saved])

  const attached = view?.attached ?? false
  usePoll(load, attached ? ATTACHED_POLL_MS : null)

  const patch = (name: string, body: Record<string, unknown>) =>
    action.run(name, async () => setView(await call(client.PATCH('/api/v1/quest/config', { body }))))

  if (saved === null || (loadError instanceof ApiError && loadError.code === 'no_workcell')) {
    return <Empty title="No workcell chosen yet" line="Pick the robot and how you drive it under Arms." />
  }
  if (view === null) {
    return loadError === null ? (
      <p className="px-1 text-muted">Reading the Quest's settings…</p>
    ) : (
      <ErrorNote error={loadError} />
    )
  }

  const config = view.config as {
    motion_frame: string
    position_scale: number
    velocity_ff: boolean
    rigid: boolean
    axis_locks: (string | null)[]
    bindings: Record<string, string>
    holds: Record<string, string>
    hold_ns: number
    haptics: HapticsWire
  }
  const followers = saved?.robot.arms.filter((arm) => arm.role === 'follower').length ?? 0
  const recordBound = [...Object.values(config.bindings), ...Object.values(config.holds)].some((binding) =>
    binding.startsWith('record_')
  )
  const busy = action.pending !== null

  return (
    <div className="flex flex-col gap-4">
      <p className="px-1 text-sm leading-5 text-muted">
        {attached
          ? 'The Quest driver is attached: a change here takes effect on the headset at once, and is kept for the next time it attaches. A headset button changes these too, and the page shows it.'
          : `Kept for the next time the Quest driver attaches to an ${view.family} robot; Activate attaches it.`}
      </p>
      <ErrorNote error={action.error ?? loadError ?? presets.error} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_1.2fr]">
        <Card className="gap-4">
          <CardLabel>Motion</CardLabel>
          <div className="flex flex-col gap-2">
            <span className="font-semibold">Motion frame</span>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Motion frame">
              {FRAMES.map((frame) => (
                <button
                  key={frame.id}
                  type="button"
                  role="radio"
                  aria-checked={config.motion_frame === frame.id}
                  disabled={busy}
                  onClick={() => config.motion_frame !== frame.id && patch('frame', { motion_frame: frame.id })}
                  className={cn(
                    'h-11 cursor-pointer rounded-sm text-sm font-semibold disabled:cursor-not-allowed',
                    config.motion_frame === frame.id ? 'bg-ink text-white' : 'bg-surface hover:bg-surface-2'
                  )}
                >
                  {frame.label}
                </button>
              ))}
            </div>
            <span className="text-[13px] leading-[18px] text-muted">
              {FRAMES.find((frame) => frame.id === config.motion_frame)?.help}
            </span>
          </div>
          <label className="flex items-center justify-between gap-4">
            <span className="flex flex-col gap-0.5">
              <span className="font-semibold">Reach scale</span>
              <span className="text-[13px] leading-[18px] text-muted">
                Multiplies how far the controller's motion carries; rotation is never scaled.
              </span>
            </span>
            <NumberField
              label="Reach scale"
              className="w-24"
              value={config.position_scale}
              disabled={busy}
              onCommit={(value) => patch('scale', { position_scale: value })}
            />
          </label>
          <Toggle
            title="Velocity feed-forward"
            help="On, each arm's target rate goes out as its velocity target, so kd stops braking a move you asked for. Off, kd damps the measured velocity."
            checked={config.velocity_ff}
            disabled={busy}
            onChange={(checked) => patch('velocity', { velocity_ff: checked })}
          />
          <Toggle
            title="Arms rigid"
            help={
              followers < 2
                ? 'For two arms: this workcell has one, so there is no pair to lock.'
                : 'The two arms move as one body, as for a box held in both jaws: the hand on the clutch drives its arm and the other follows at the transform between them. Neither jaw moves while it is on.'
            }
            checked={config.rigid}
            disabled={busy || (followers < 2 && !config.rigid)}
            onChange={(checked) => patch('rigid', { rigid: checked })}
          />
          <div className="flex flex-col gap-1.5">
            <span className="flex flex-col gap-0.5">
              <span className="font-semibold">Axis lock</span>
              <span className="text-[13px] leading-[18px] text-muted">
                An arm under a lock moves only along the axes it keeps, through any number of clutches, until its button
                is pressed again. Bind Axis lock to a button to pick the axes.
              </span>
            </span>
            {config.axis_locks.slice(0, Math.max(1, Math.min(followers, 2))).map((lock, index) => (
              <div key={index} className="flex min-h-9 items-center justify-between gap-3 text-sm">
                <span>
                  <span className="text-muted">
                    {followers > 1 ? (index === 0 ? 'Left arm' : 'Right arm') : 'Arm'}:{' '}
                  </span>
                  {lock === null ? 'every axis' : <LockSummary lock={parseAxisLock(lock)} />}
                </span>
                {lock !== null && (
                  <Button
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      patch('release lock', {
                        axis_locks: config.axis_locks.map((held, at) => (at === index ? null : held)),
                      })
                    }
                  >
                    Release
                  </Button>
                )}
              </div>
            ))}
          </div>
        </Card>
        <Card className="gap-3">
          <div className="flex items-center justify-between">
            <CardLabel>Buttons</CardLabel>
            {busy && <Spinner className="size-4 text-muted" />}
          </div>
          <div className="grid grid-cols-1 gap-x-5 gap-y-3 md:grid-cols-2">
            {(['left', 'right'] as const).map((hand) => (
              <div key={hand} className="flex flex-col gap-2.5">
                <span className="text-sm font-semibold text-muted">
                  {hand === 'left' ? 'Left controller' : 'Right controller'}
                </span>
                {view.buttons
                  .filter((button) => button.startsWith(`${hand}_`))
                  .map((button) => (
                    <div key={button} className="flex items-start gap-2">
                      <span className="flex h-11 w-16 shrink-0 items-center justify-center rounded-sm bg-surface font-mono text-sm font-semibold">
                        {buttonLabel(button)}
                      </span>
                      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                        <Binding
                          name={`${buttonLabel(button)} button`}
                          kind="Press"
                          button={button}
                          binding={config.bindings[button] ?? null}
                          actions={view.actions}
                          profiles={profiles}
                          presets={presets.value ?? []}
                          disabled={busy}
                          onChange={(binding) => patch(`bind ${button}`, { bindings: { [button]: binding } })}
                        />
                        <Binding
                          name={`${buttonLabel(button)} hold`}
                          kind="Hold"
                          button={button}
                          binding={config.holds[button] ?? null}
                          actions={view.actions}
                          profiles={profiles}
                          presets={presets.value ?? []}
                          disabled={busy}
                          onChange={(binding) => patch(`bind ${button} hold`, { holds: { [button]: binding } })}
                        />
                      </div>
                    </div>
                  ))}
              </div>
            ))}
          </div>
          <label className="flex items-center justify-between gap-4">
            <span className="flex flex-col gap-0.5">
              <span className="font-semibold">Hold for, ms</span>
              <span className="text-[13px] leading-[18px] text-muted">
                How long a button is held before its hold fires. A button with a hold fires its press when let go
                sooner, rather than as it goes down.
              </span>
            </span>
            <NumberField
              label="Hold for, milliseconds"
              className="w-24"
              value={config.hold_ns / NS_PER_MS}
              disabled={busy}
              onCommit={(value) => patch('hold', { hold_ns: Math.round(value * NS_PER_MS) })}
            />
          </label>
          {(['bindings', 'holds'] as const).flatMap((table) =>
            Object.entries(config[table])
              .filter(([, binding]) => parseBinding(binding).verb === 'toggle_axis_lock')
              .map(([button, binding]) => (
                <AxisLockBinding
                  key={`${table} ${button}`}
                  name={`${buttonLabel(button)} ${table === 'holds' ? 'hold' : 'button'}`}
                  argument={parseBinding(binding).argument ?? ''}
                  followers={followers}
                  disabled={busy}
                  onChange={(argument) =>
                    patch(`bind ${button}`, { [table]: { [button]: `toggle_axis_lock:${argument}` } })
                  }
                />
              ))
          )}
          {!recordBound && (
            <p className="text-[13px] leading-[18px] text-warn">
              No button starts or stops recording, so episodes are recorded from the Teleop page only. Bind Start and
              Stop recording to buttons to record from the headset.
            </p>
          )}
          <p className="text-[13px] leading-[18px] text-muted">
            Mark success and Mark failure stop the episode being recorded saying how it went, as the Teleop page's
            Success and Failure do; with none recording, they relabel the one recorded last.
          </p>
          <p className="text-[13px] leading-[18px] text-muted">
            The triggers are not buttons here: the side trigger is the clutch and the index trigger the gripper. Switch
            tuning profile offers the end-effector pose profiles saved under Tuning, since the headset drives through
            that controller.
          </p>
        </Card>
        <QuestAnnotations
          presets={presets.value ?? []}
          buttons={view.buttons}
          bindings={config.bindings}
          holds={config.holds}
          titles={ACTION_TITLES}
          disabled={busy || presets.value === undefined}
          onSave={(edited) =>
            void action.run('annotations', async () => {
              await call(client.PUT('/api/v1/annotation-presets', { body: edited }))
              presets.reload()
            })
          }
          onBind={(change) => patch('bind annotation', change)}
        />
        <QuestHaptics
          haptics={config.haptics}
          attached={attached}
          busy={busy}
          onPatch={(name, change) => patch(name, { haptics: change })}
          onFeel={(cue, hand) =>
            action.run(`feel ${cue} ${hand}`, () => call(client.POST('/api/v1/quest/feel', { body: { cue, hand } })))
          }
        />
      </div>
    </div>
  )
}

function Toggle({
  title,
  help,
  checked,
  disabled,
  onChange,
}: {
  title: string
  help: string
  checked: boolean
  disabled: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <label className="flex items-center justify-between gap-4">
      <span className="flex flex-col gap-0.5">
        <span className="font-semibold">{title}</span>
        <span className="text-[13px] leading-[18px] text-muted">{help}</span>
      </span>
      <Switch checked={checked} disabled={disabled} onCheckedChange={onChange} aria-label={title} />
    </label>
  )
}

const selectClass =
  'h-11 min-w-0 cursor-pointer rounded-sm border border-line-strong bg-card px-2.5 text-sm outline-none focus-visible:border-ink disabled:cursor-not-allowed disabled:opacity-40'

/**
 * One button's press or hold binding: the action, and the hand `recenter` takes, the factor `scale` multiplies by, the
 * profile `switch_profile` switches to, the annotation `annotate` pins. The arms and axes `toggle_axis_lock` locks are picked under the buttons, where
 * there is room to draw them.
 */
function Binding({
  name,
  kind,
  button,
  binding,
  actions,
  profiles,
  presets,
  disabled,
  onChange,
}: {
  name: string
  kind: 'Press' | 'Hold'
  button: string
  binding: string | null
  actions: string[]
  profiles: TuningProfile[]
  presets: AnnotationPreset[]
  disabled: boolean
  onChange: (binding: string | null) => void
}) {
  const { verb, argument } = binding === null ? { verb: '', argument: null } : parseBinding(binding)
  const bindWith = (nextVerb: string, nextArgument: string | null) =>
    onChange(nextArgument === null ? nextVerb : `${nextVerb}:${nextArgument}`)
  const firstProfile = profiles[0]
  const firstPreset = presets[0]
  return (
    <div className="flex items-start gap-2">
      <span className="flex h-11 w-10 shrink-0 items-center text-[13px] text-muted">{kind}</span>
      {/* The action's argument wraps below it where the column is too narrow for both. */}
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        <select
          aria-label={name}
          className={cn(selectClass, 'min-w-44 flex-1')}
          value={verb}
          disabled={disabled}
          onChange={(event) => {
            const next = event.target.value
            if (next === '') onChange(null)
            else if (next === 'switch_profile') bindWith(next, firstProfile ? String(firstProfile.id) : null)
            else if (next === 'annotate') bindWith(next, firstPreset ? String(firstPreset.id) : null)
            else bindWith(next, defaultArgument(next, button))
          }}
        >
          <option value="">Nothing</option>
          {actions.map((name) => (
            <option
              key={name}
              value={name}
              disabled={
                (name === 'switch_profile' && firstProfile === undefined) ||
                (name === 'annotate' && firstPreset === undefined)
              }
            >
              {ACTION_TITLES[name] ?? name}
              {name === 'switch_profile' && firstProfile === undefined ? ' (save one under Tuning first)' : ''}
              {name === 'annotate' && firstPreset === undefined ? ' (define one under Annotations first)' : ''}
            </option>
          ))}
        </select>
        {verb === 'switch_profile' && (
          <select
            aria-label={`${name} profile`}
            className={cn(selectClass, 'min-w-32')}
            value={argument ?? ''}
            disabled={disabled}
            onChange={(event) => bindWith(verb, event.target.value)}
          >
            {argument !== null && !profiles.some((profile) => String(profile.id) === argument) && (
              <option value={argument}>Profile {argument} (deleted)</option>
            )}
            {profiles.map((profile) => (
              <option key={profile.id} value={profile.id}>
                {profile.name}
                {profile.unfit === null ? '' : ' (not for this robot)'}
              </option>
            ))}
          </select>
        )}
        {verb === 'annotate' && (
          <select
            aria-label={`${name} annotation`}
            className={cn(selectClass, 'min-w-32')}
            value={argument ?? ''}
            disabled={disabled}
            onChange={(event) => bindWith(verb, event.target.value)}
          >
            {argument !== null && !presets.some((preset) => String(preset.id) === argument) && (
              <option value={argument}>Annotation {argument} (deleted)</option>
            )}
            {presets.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.value ? `${preset.key} = ${preset.value}` : preset.key}
              </option>
            ))}
          </select>
        )}
        {HAND_VERBS.has(verb) && (
          <select
            aria-label={`${name} ${verb === 'recenter' ? 'recenter' : 'controller'} hand`}
            className={cn(selectClass, 'w-24')}
            value={argument ?? 'left'}
            disabled={disabled}
            onChange={(event) => bindWith(verb, event.target.value)}
          >
            <option value="left">Left</option>
            <option value="right">Right</option>
          </select>
        )}
        {(verb === 'scale' || verb === 'set_scale') && (
          <span className="flex items-center gap-1 text-sm text-muted">
            {verb === 'scale' ? '×' : '='}
            <NumberField
              label={verb === 'scale' ? `${name} scale factor` : `${name} reach scale`}
              className="w-20"
              value={argument === null ? undefined : Number(argument)}
              disabled={disabled}
              onCommit={(value) => bindWith(verb, String(value))}
            />
          </span>
        )}
      </div>
    </div>
  )
}

const ARMS: { id: LockedArms; label: string }[] = [
  { id: 'left', label: 'Left arm' },
  { id: 'right', label: 'Right arm' },
  { id: 'both', label: 'Both arms' },
]

/** The arms an axis lock button locks, on a workcell with two to choose from, and the axes they keep. */
function AxisLockBinding({
  name,
  argument,
  followers,
  disabled,
  onChange,
}: {
  name: string
  argument: string
  followers: number
  disabled: boolean
  onChange: (argument: string) => void
}) {
  const { arms, lock } = parseAxisLockBinding(argument)
  return (
    <div className="flex flex-col gap-2 border-t border-line pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold">{name}'s axis lock</span>
        {followers > 1 && (
          <select
            aria-label={`${name} locked arms`}
            className={selectClass}
            value={arms}
            disabled={disabled}
            onChange={(event) => onChange(`${event.target.value}:${axisLockName(lock)}`)}
          >
            {ARMS.map((choice) => (
              <option key={choice.id} value={choice.id}>
                {choice.label}
              </option>
            ))}
          </select>
        )}
      </div>
      <AxisLockPicker lock={lock} disabled={disabled} onChange={(next) => onChange(`${arms}:${axisLockName(next)}`)} />
    </div>
  )
}
