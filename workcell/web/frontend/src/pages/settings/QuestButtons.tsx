import { RotateCcw } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { ApiError, call, client, type Schemas } from '@/api/client'
import { useEvents, type StreamEvent } from '@/api/stream'
import { buttonLabel, defaultArgument, type LockedArms, parseBinding } from '@/api/teleop'
import { loadProfiles, profilesOf, type TuningProfile } from '@/api/tuning'
import { familyLabel, type WorkcellWire } from '@/api/workcell'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Card, CardLabel } from '@/components/ui/Card'
import { Dialog, DialogClose, DialogContent } from '@/components/ui/Dialog'
import { Spinner } from '@/components/ui/Spinner'
import { Switch } from '@/components/ui/Switch'
import { useAction } from '@/lib/useAction'
import { usePoll } from '@/lib/usePoll'
import { cn } from '@/lib/utils'

import { useLoaded } from '../robot-info/data'
import { AxisLockSetting } from './AxisLockSetting'
import { NumberField } from './NumberField'
import type { AnnotationPreset } from './Annotations'
import { type HapticsWire, QuestHaptics } from './QuestHaptics'
import { NoWorkcell } from './NoWorkcell'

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
// The actions whose argument is the arms they lock or unlock.
const LOCK_VERBS = new Set(['axis_lock_on', 'axis_lock_off', 'toggle_axis_lock'])
// The actions that stop an episode, and the outcome they label it with; none is unlabeled.
const STOP_VERBS = new Set(['record_stop', 'toggle_recording'])

/** What the picker calls each action; the binding table names them as `GET /quest/config` lists them. */
const ACTION_TITLES: Record<string, string> = {
  recenter: 'Recenter forward',
  set_motion_frame: 'Set motion frame',
  toggle_motion_frame: 'Toggle gripper / world frame',
  scale: 'Multiply reach scale',
  set_scale: 'Set reach scale',
  velocity_on: 'Velocity feed-forward on',
  velocity_off: 'Velocity feed-forward off',
  toggle_velocity: 'Toggle velocity feed-forward',
  rigid_on: 'Arms rigid on',
  rigid_off: 'Arms rigid off',
  toggle_rigid: 'Toggle arms rigid',
  axis_lock_on: 'Axis lock on',
  axis_lock_off: 'Axis lock off',
  toggle_axis_lock: 'Toggle axis lock',
  rehome: 'Return to home pose',
  record_start: 'Start recording',
  record_stop: 'Stop recording',
  toggle_recording: 'Toggle recording',
  mark_success: 'Mark success',
  mark_failure: 'Mark failure',
  annotate: 'Pin annotation',
  switch_profile: 'Switch tuning profile',
  controller_on: 'Controller on',
  controller_off: 'Controller off',
  toggle_controller: 'Toggle controller',
  take_arms: 'Take over from the policy',
  hand_back: 'Hand back to the policy',
  take_over: 'Toggle take over',
}

const OUTCOMES = [
  { id: 'unlabeled', label: 'Unlabeled' },
  { id: 'success', label: 'As success' },
  { id: 'failure', label: 'As failure' },
] as const

const FRAMES = [
  {
    id: 'gripper',
    label: 'Gripper',
    help: "Moves follow the gripper's own axes, whichever way it points.",
  },
  {
    id: 'world',
    label: 'World',
    help: 'Up is up and forward is forward, whichever way the gripper faces. Recenter sets forward.',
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
  const [confirmingReset, setConfirmingReset] = useState(false)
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
  // Attaching or dropping the Quest driver changes whether this page edits the live app or the kept configuration.
  useEvents(
    useCallback(
      (event: StreamEvent) => {
        if (event.kind === 'driver') load()
      },
      [load]
    )
  )

  const attached = view?.attached ?? false
  usePoll(load, attached ? ATTACHED_POLL_MS : null)

  const patch = (name: string, body: Record<string, unknown>) =>
    action.run(name, async () => setView(await call(client.PATCH('/api/v1/quest/config', { body }))))
  const reset = () =>
    action.run('reset', async () => {
      setView(await call(client.DELETE('/api/v1/quest/config')))
      setConfirmingReset(false)
    })

  if (saved === null || (loadError instanceof ApiError && loadError.code === 'no_workcell')) {
    return <NoWorkcell />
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
    // The axes each arm keeps while locked; absent from an app that keeps them on its buttons instead.
    axis_lock?: string[]
    bindings: Record<string, string>
    holds: Record<string, string>
    hold_ns: number
    haptics: HapticsWire
  }
  const followers = saved?.robot.arms.filter((arm) => arm.role === 'follower').length ?? 0
  const recordBound = [...Object.values(config.bindings), ...Object.values(config.holds)].some(
    (binding) => binding.startsWith('record_') || binding.startsWith('toggle_recording')
  )
  const busy = action.pending !== null

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-4 px-1">
        <p className="text-sm leading-5 text-muted">
          {attached
            ? 'Changes take effect on Quest teleop at once.'
            : `Kept for the next time Quest teleop drives an ${familyLabel(view.family)}.`}
        </p>
        <Button size="sm" disabled={busy} onClick={() => setConfirmingReset(true)}>
          <RotateCcw className="size-4" />
          Reset to shipped
        </Button>
      </div>
      <Dialog open={confirmingReset} onOpenChange={setConfirmingReset}>
        <DialogContent title="Reset the Quest to shipped?" className="max-w-130">
          <p className="text-[15px] leading-6">
            The motion, every button and every haptic go back to what ships for the {familyLabel(view.family)}
            {attached ? ', on Quest teleop at once' : ''}. Every change made here is lost.
          </p>
          <ErrorNote error={action.error} />
          <div className="flex justify-end gap-3">
            <DialogClose asChild>
              <Button>Keep my settings</Button>
            </DialogClose>
            <Button variant="danger" disabled={busy} onClick={() => void reset()}>
              Reset to shipped
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      <ErrorNote error={action.error ?? loadError ?? presets.error} />
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[1fr_1.2fr]">
        <div className="flex flex-col gap-4">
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
              help="Smoother, less sluggish following of fast hand moves."
              checked={config.velocity_ff}
              disabled={busy}
              onChange={(checked) => patch('velocity', { velocity_ff: checked })}
            />
            <Toggle
              title="Arms rigid"
              help={followers < 2 ? 'Needs two arms.' : 'Both arms move as one, as when carrying a box between them.'}
              checked={config.rigid}
              disabled={busy || (followers < 2 && !config.rigid)}
              onChange={(checked) => patch('rigid', { rigid: checked })}
            />
          </Card>
          {saved && (
            <AxisLockSetting
              saved={saved}
              locks={config.axis_lock}
              held={config.axis_locks}
              busy={busy}
              onPatch={(name, body) => void patch(name, body)}
            />
          )}
        </div>
        <Card className="@container gap-3">
          <div className="flex items-center justify-between">
            <CardLabel>Buttons</CardLabel>
            {busy && <Spinner className="size-4 text-muted" />}
          </div>
          {/* The two controllers side by side only where the card is wide enough for both, whatever the window. */}
          <div className="grid grid-cols-1 gap-x-5 gap-y-3 @2xl:grid-cols-2">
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
                          followers={followers}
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
                          followers={followers}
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
          {!recordBound && (
            <p className="text-[13px] leading-[18px] text-warn">
              No button records: set Start and Stop recording, or Toggle recording, to record from the headset.
            </p>
          )}
          <p className="text-[13px] leading-[18px] text-muted">
            The side trigger is the clutch and the index trigger the gripper.
          </p>
        </Card>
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
 * One button's press or hold binding: the action, and the hand `recenter` takes, the frame `set_motion_frame` sets, the
 * factor `scale` multiplies by, the profile `switch_profile` switches to, the annotation `annotate` pins, the arms an axis
 * lock switch locks, to the axes set under Axis lock, and the outcome a recording stop labels the episode with.
 */
function Binding({
  name,
  kind,
  button,
  binding,
  actions,
  profiles,
  presets,
  followers,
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
  followers: number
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
              {name === 'switch_profile' && firstProfile === undefined ? ' (save one under Gains & speeds first)' : ''}
              {name === 'annotate' && firstPreset === undefined
                ? ' (define one under Settings › Annotations first)'
                : ''}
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
                {preset.value ? `${preset.key}: ${preset.value}` : preset.key}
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
        {verb === 'set_motion_frame' && (
          <select
            aria-label={`${name} frame`}
            className={cn(selectClass, 'w-28')}
            value={argument ?? 'gripper'}
            disabled={disabled}
            onChange={(event) => bindWith(verb, event.target.value)}
          >
            {FRAMES.map((frame) => (
              <option key={frame.id} value={frame.id}>
                {frame.label}
              </option>
            ))}
          </select>
        )}
        {STOP_VERBS.has(verb) && (
          <select
            aria-label={`${name} outcome`}
            className={cn(selectClass, 'w-32')}
            value={argument ?? 'unlabeled'}
            disabled={disabled}
            // Unlabeled is the bare action, which every release reads.
            onChange={(event) => bindWith(verb, event.target.value === 'unlabeled' ? null : event.target.value)}
          >
            {OUTCOMES.map((outcome) => (
              <option key={outcome.id} value={outcome.id}>
                {outcome.label}
              </option>
            ))}
          </select>
        )}
        {LOCK_VERBS.has(verb) && followers > 1 && (
          <select
            aria-label={`${name} locked arms`}
            className={cn(selectClass, 'w-32')}
            // An older app's binding names the lock after the arms; the arms are all that is read here.
            value={(argument ?? 'left').split(':')[0]}
            disabled={disabled}
            onChange={(event) => bindWith(verb, event.target.value)}
          >
            {ARMS.map((choice) => (
              <option key={choice.id} value={choice.id}>
                {choice.label}
              </option>
            ))}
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
