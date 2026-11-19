import { Check, ChevronDown, ChevronRight, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'

import { call, client } from '@/api/client'
import { useEventLog } from '@/api/robot'
import {
  armPresetLine,
  armPresetsOf,
  controllerLabel,
  gainText,
  GRIPPER_FIELDS,
  gripperPresetLine,
  gripperPresetsOf,
  loadProfiles,
  profilesOf,
  type ArmPreset,
  type ControllerSettings,
  type GripperPreset,
  type TuningProfile,
} from '@/api/tuning'
import { gripperLabel, variantLabel } from '@/api/workcell'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Card, CardLabel } from '@/components/ui/Card'
import { Dialog, DialogClose, DialogContent } from '@/components/ui/Dialog'
import { Spinner } from '@/components/ui/Spinner'
import { useAction } from '@/lib/useAction'
import { cn } from '@/lib/utils'

import { useLoaded } from '../robot-info/data'

// The longest name the backend takes for a profile or a preset.
const NAME_MAX = 64

const selectClass =
  'h-9 min-w-0 flex-1 cursor-pointer truncate rounded-sm border border-line-strong bg-card px-2 text-sm font-semibold outline-none focus-visible:border-ink disabled:cursor-not-allowed disabled:opacity-40'
const inputClass =
  'h-9 min-w-0 flex-1 rounded-sm border border-line-strong bg-card px-2.5 text-sm outline-none focus-visible:border-ink'

/**
 * One controller's tuning profiles, and the presets they are made of. A profile pairs an arm preset, this
 * controller's joint gains and speeds, with a gripper preset, the gripper's gains and grip assist; switching to it
 * ramps the controller there, and the next Activate starts on it. Presets are saved from what the controller runs, and
 * shared: changing one changes every profile made with it.
 */
export function Profiles({
  controller,
  live,
  blocked,
  onApplied,
}: {
  controller: string
  live: boolean
  /** Why nothing may be switched or saved right now, `null` when it may: edits not yet applied, a call under way. */
  blocked: string | null
  onApplied: (settings: ControllerSettings) => void
}) {
  const loaded = useLoaded(loadProfiles)
  const { reload } = loaded
  // A save, a switch, a reset and a delete each say so on the stream, from this page or another.
  const lastSettingsEvent = useEventLog().find((event) => event.kind === 'settings')
  useEffect(reload, [reload, lastSettingsEvent])
  const action = useAction()
  const [making, setMaking] = useState(false)
  const profiles = profilesOf(loaded.value, controller)
  const armPresets = armPresetsOf(loaded.value, controller)
  const gripperPresets = gripperPresetsOf(loaded.value)
  const busy = action.pending !== null
  // What needs the robot running: a switch, and a preset taken from what runs.
  // Saving a preset takes what the controller runs; switching to one needs no robot, and the next Activate starts on it.
  const runningWhy = blocked ?? (live ? null : 'Activate the robot to save what it runs')
  // A gripper preset is shared between controllers, so a profile it is in may be another controller's.
  const nameOf = (id: number) => {
    const found = loaded.value?.profiles.find((profile) => profile.id === id)
    if (found === undefined) return `profile ${id}`
    return found.controller === controller ? found.name : `${found.name} (${controllerLabel(found.controller)})`
  }

  const run = (name: string, request: () => Promise<unknown>) =>
    action.run(name, async () => {
      const result = await request()
      reload()
      return result
    })
  const switchTo = (profile: TuningProfile) =>
    run(`switch ${profile.id}`, async () => {
      const settings = await call(
        client.POST('/api/v1/tuning/profiles/{profile_id}/apply', { params: { path: { profile_id: profile.id } } })
      )
      // With the robot down nothing runs: the profile is kept for the next Activate.
      if (settings !== null) onApplied(settings as ControllerSettings)
    })
  const patchProfile = (
    profile: TuningProfile,
    body: { name?: string; arm_preset?: number; gripper_preset?: number | null }
  ) =>
    run(`patch ${profile.id}`, () =>
      call(client.PATCH('/api/v1/tuning/profiles/{profile_id}', { params: { path: { profile_id: profile.id } }, body }))
    )
  const deleteProfile = (profile: TuningProfile) =>
    run(`delete ${profile.id}`, () =>
      call(client.DELETE('/api/v1/tuning/profiles/{profile_id}', { params: { path: { profile_id: profile.id } } }))
    )
  const saveArmPreset = (name: string) =>
    run('save arm', () => call(client.POST('/api/v1/tuning/arm-presets', { body: { name, controller } })))
  const patchArmPreset = (preset: ArmPreset, body: { name?: string; capture?: boolean }) =>
    run(`patch arm ${preset.id}`, () =>
      call(
        client.PATCH('/api/v1/tuning/arm-presets/{preset_id}', {
          params: { path: { preset_id: preset.id } },
          body: { capture: false, ...body },
        })
      )
    )
  const deleteArmPreset = (preset: ArmPreset) =>
    run(`delete arm ${preset.id}`, () =>
      call(client.DELETE('/api/v1/tuning/arm-presets/{preset_id}', { params: { path: { preset_id: preset.id } } }))
    )
  const saveGripperPreset = (name: string) =>
    run('save gripper', () => call(client.POST('/api/v1/tuning/gripper-presets', { body: { name, controller } })))
  const patchGripperPreset = (preset: GripperPreset, body: { name?: string; capture_from?: string }) =>
    run(`patch gripper ${preset.id}`, () =>
      call(
        client.PATCH('/api/v1/tuning/gripper-presets/{preset_id}', { params: { path: { preset_id: preset.id } }, body })
      )
    )
  const deleteGripperPreset = (preset: GripperPreset) =>
    run(`delete gripper ${preset.id}`, () =>
      call(client.DELETE('/api/v1/tuning/gripper-presets/{preset_id}', { params: { path: { preset_id: preset.id } } }))
    )

  return (
    <Card className="gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <CardLabel>Profiles · {controllerLabel(controller)}</CardLabel>
          <p className="max-w-[100ch] text-sm leading-5 text-muted">
            Saved sets of gains to switch between. The next Activate starts on the one switched to last.
          </p>
        </div>
        <Dialog open={making} onOpenChange={setMaking}>
          <Button variant="dark" size="sm" disabled={busy} onClick={() => setMaking(true)}>
            <Plus className="size-4" />
            New profile
          </Button>
          {making && (
            <NewProfile
              controller={controller}
              armPresets={armPresets}
              gripperPresets={gripperPresets}
              active={profiles.find((profile) => profile.active)}
              runningWhy={runningWhy}
              onSaveArmPreset={saveArmPreset}
              onSaveGripperPreset={saveGripperPreset}
              onMade={() => {
                setMaking(false)
                reload()
              }}
            />
          )}
        </Dialog>
      </div>
      <ErrorNote error={action.error ?? loaded.error} />
      {profiles.length === 0 ? (
        <p className="rounded-md bg-surface px-4 py-3 text-sm text-muted">
          No {controllerLabel(controller).toLowerCase()} profiles yet.{' '}
          {live
            ? 'Tune the arms and Apply, save what runs as a preset below, then make a profile of it.'
            : 'Tune the arms and Save to workcell, then Activate: save what runs as a preset below, then make a profile of it.'}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {profiles.map((profile) => (
            <ProfileRow
              key={profile.id}
              profile={profile}
              armPresets={armPresets}
              gripperPresets={gripperPresets}
              busy={busy}
              runningWhy={blocked}
              switching={action.pending === `switch ${profile.id}`}
              onSwitch={() => void switchTo(profile)}
              onPatch={(body) => void patchProfile(profile, body)}
              onDelete={() => void deleteProfile(profile)}
            />
          ))}
        </ul>
      )}
      <div className="grid gap-4 border-t border-line pt-4 lg:grid-cols-2">
        <PresetList
          title={`Arm presets · ${controllerLabel(controller)}`}
          empty="No arm presets yet."
          saveLabel="Save running arm gains"
          placeholder="Name, e.g. stiff"
          runningWhy={runningWhy}
          busy={busy}
          onSave={saveArmPreset}
        >
          {armPresets.map((preset) => (
            <PresetRow
              key={preset.id}
              name={preset.name}
              line={armPresetLine(preset)}
              unfit={preset.unfit}
              usedBy={preset.profiles.map(nameOf)}
              busy={busy}
              runningWhy={runningWhy}
              onRename={(name) => void patchArmPreset(preset, { name })}
              onUpdate={() => void patchArmPreset(preset, { capture: true })}
              onDelete={() => void deleteArmPreset(preset)}
            >
              <ArmDetail preset={preset} />
            </PresetRow>
          ))}
        </PresetList>
        <PresetList
          title="Gripper presets"
          empty="No gripper presets yet."
          saveLabel="Save running gripper settings"
          placeholder="Name, e.g. firm"
          runningWhy={runningWhy}
          busy={busy}
          onSave={saveGripperPreset}
        >
          {gripperPresets.map((preset) => (
            <PresetRow
              key={preset.id}
              name={preset.name}
              tag={gripperLabel(preset.gripper)}
              line={gripperPresetLine(preset)}
              unfit={preset.fits ? null : `No arm here carries the ${gripperLabel(preset.gripper)}`}
              usedBy={preset.profiles.map(nameOf)}
              busy={busy}
              runningWhy={runningWhy}
              onRename={(name) => void patchGripperPreset(preset, { name })}
              onUpdate={() => void patchGripperPreset(preset, { capture_from: controller })}
              onDelete={() => void deleteGripperPreset(preset)}
            >
              <GripperDetail preset={preset} />
            </PresetRow>
          ))}
        </PresetList>
      </div>
    </Card>
  )
}

/** A profile: its name, whether it runs, and the two presets it pairs, each swapped for another in place. */
function ProfileRow({
  profile,
  armPresets,
  gripperPresets,
  busy,
  runningWhy,
  switching,
  onSwitch,
  onPatch,
  onDelete,
}: {
  profile: TuningProfile
  armPresets: ArmPreset[]
  gripperPresets: GripperPreset[]
  busy: boolean
  runningWhy: string | null
  switching: boolean
  onSwitch: () => void
  onPatch: (body: { name?: string; arm_preset?: number; gripper_preset?: number | null }) => void
  onDelete: () => void
}) {
  const fits = profile.unfit === null
  const arm = armPresets.find((preset) => preset.id === profile.arm_preset)
  const gripper = gripperPresets.find((preset) => preset.id === profile.gripper_preset)
  return (
    <li
      className={cn(
        'flex flex-col gap-3 rounded-lg border p-3',
        profile.active ? 'border-accent bg-accent/5' : 'border-line bg-card'
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Name name={profile.name} disabled={busy} onRename={(name) => onPatch({ name })} />
        {profile.active && (
          <span className="rounded-[6px] bg-accent px-1.5 py-0.5 text-[11px] font-bold text-ink">ACTIVE</span>
        )}
        {!fits && (
          <span className="text-[13px] text-bad-ink" title={profile.unfit ?? undefined}>
            Not for this robot
          </span>
        )}
        <span className="flex-1" />
        <DeleteButton what={`the ${profile.name} profile`} disabled={busy} onDelete={onDelete} />
        <Button
          size="sm"
          variant={profile.active ? 'quiet' : 'primary'}
          disabled={busy || !fits || profile.active || runningWhy !== null}
          title={profile.active ? 'The controller runs this profile' : (runningWhy ?? profile.unfit ?? undefined)}
          onClick={onSwitch}
        >
          {switching ? <Spinner className="size-4" /> : <Check className="size-4" />}
          {profile.active ? 'Running' : 'Switch'}
        </Button>
      </div>
      <div className="grid gap-2 md:grid-cols-2">
        <Part label="Arm" line={arm ? armPresetLine(arm) : 'Its arm preset was deleted'}>
          <select
            aria-label={`${profile.name} arm preset`}
            className={selectClass}
            value={profile.arm_preset}
            disabled={busy}
            onChange={(event) => onPatch({ arm_preset: Number(event.target.value) })}
          >
            {armPresets.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.name}
                {preset.unfit === null ? '' : ' (not for this robot)'}
              </option>
            ))}
          </select>
        </Part>
        <Part label="Gripper" line={gripper ? gripperPresetLine(gripper) : 'The grippers keep what they run'}>
          <select
            aria-label={`${profile.name} gripper preset`}
            className={selectClass}
            value={profile.gripper_preset ?? ''}
            disabled={busy}
            onChange={(event) =>
              onPatch({ gripper_preset: event.target.value === '' ? null : Number(event.target.value) })
            }
          >
            <option value="">None</option>
            {gripperPresets.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.name}
                {preset.fits ? '' : ' (not for this robot)'}
              </option>
            ))}
          </select>
        </Part>
      </div>
    </li>
  )
}

/** One half of a profile: what it is, the preset it is on, and that preset's numbers. */
function Part({ label, line, children }: { label: string; line: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 rounded-md bg-surface px-3 py-2">
      <div className="flex items-center gap-2">
        <span className="w-14 shrink-0 text-[11px] font-semibold tracking-[0.06em] text-muted uppercase">{label}</span>
        {children}
      </div>
      <span className="font-mono text-xs text-ink-2">{line}</span>
    </div>
  )
}

/** A column of presets of one kind, and the line that saves what runs as another. */
function PresetList({
  title,
  empty,
  saveLabel,
  placeholder,
  runningWhy,
  busy,
  onSave,
  children,
}: {
  title: string
  empty: string
  saveLabel: string
  placeholder: string
  runningWhy: string | null
  busy: boolean
  onSave: (name: string) => Promise<unknown>
  children: ReactNode[]
}) {
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <h3 className="text-[13px] font-semibold">{title}</h3>
      {children.length === 0 ? (
        <p className="text-sm text-muted">{empty}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line rounded-md border border-line">{children}</ul>
      )}
      <SaveRunning label={saveLabel} placeholder={placeholder} why={runningWhy} busy={busy} onSave={onSave} />
    </section>
  )
}

/** A name and the button that saves what the controller runs under it, cleared once saved. */
function SaveRunning({
  label,
  placeholder,
  why,
  busy,
  onSave,
}: {
  label: string
  placeholder: string
  why: string | null
  busy: boolean
  onSave: (name: string) => Promise<unknown>
}) {
  const [name, setName] = useState('')
  const save = async () => {
    if ((await onSave(name.trim())) === true) setName('')
  }
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      <input
        aria-label={`Name for ${label.toLowerCase()}`}
        value={name}
        maxLength={NAME_MAX}
        placeholder={placeholder}
        disabled={why !== null}
        title={why ?? undefined}
        onChange={(event) => setName(event.target.value)}
        className={inputClass}
      />
      <Button
        type="submit"
        size="sm"
        variant="quiet"
        disabled={why !== null || busy || name.trim() === ''}
        title={why ?? undefined}
      >
        <Plus className="size-4" />
        {label}
      </Button>
    </form>
  )
}

/** One preset: its name, its numbers in a line, the profiles made with it, and its full numbers a tap away. */
function PresetRow({
  name,
  tag,
  line,
  unfit,
  usedBy,
  busy,
  runningWhy,
  onRename,
  onUpdate,
  onDelete,
  children,
}: {
  name: string
  tag?: string
  line: string
  unfit: string | null
  usedBy: string[]
  busy: boolean
  runningWhy: string | null
  onRename: (name: string) => void
  onUpdate: () => void
  onDelete: () => void
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const used = usedBy.length > 0
  return (
    <li className={cn('flex flex-col gap-1.5 px-3 py-2.5', unfit !== null && 'opacity-60')}>
      <div className="flex items-center gap-x-2">
        <button
          type="button"
          aria-label={open ? `Hide ${name}'s numbers` : `Show ${name}'s numbers`}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="flex size-7 cursor-pointer items-center justify-center rounded-sm text-muted hover:bg-surface hover:text-ink"
        >
          {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
        </button>
        <Name name={name} disabled={busy} onRename={onRename} />
        {tag && <span className="truncate font-mono text-[11px] text-muted">{tag}</span>}
        <span className="flex-1" />
        <Button
          size="sm"
          variant="ghost"
          aria-label={`Update ${name} from what runs`}
          disabled={busy || unfit !== null || runningWhy !== null}
          title={
            runningWhy ??
            unfit ??
            `Take what runs now${used ? `; ${usedBy.join(', ')} change${usedBy.length > 1 ? '' : 's'} with it` : ''}`
          }
          onClick={onUpdate}
        >
          <RefreshCw className="size-4" />
        </Button>
        <DeleteButton
          what={name}
          disabled={busy || used}
          title={
            used ? `In ${usedBy.join(', ')}: change or delete ${usedBy.length > 1 ? 'those' : 'it'} first` : undefined
          }
          onDelete={onDelete}
        />
      </div>
      <span className="pl-9 font-mono text-xs text-ink-2">{line}</span>
      <span className="pl-9 text-xs text-muted" title={unfit ?? undefined}>
        {unfit !== null ? 'Not for this robot' : used ? `In ${usedBy.join(', ')}` : 'In no profile'}
      </span>
      {open && <div className="pl-9">{children}</div>}
    </li>
  )
}

/** Every joint's gains and speed an arm preset holds, a table per kind of arm and per arm tuned apart from its kind. */
function ArmDetail({ preset }: { preset: ArmPreset }) {
  const apartOf = (kind: ArmPreset['arms'][number]) =>
    preset.arms.filter((arm) => arm.arm && arm.variant === kind.variant && arm.role === kind.role).map((arm) => arm.arm)
  return (
    <div className="flex flex-col gap-3 pt-1">
      {preset.arms.map((arm) => (
        <table key={`${arm.role} ${arm.variant} ${arm.arm ?? ''}`} className="w-full max-w-md font-mono text-xs">
          <caption className="pb-1 text-left font-sans text-[11px] font-semibold text-muted">
            {arm.role} {variantLabel(arm.variant)}
            {arm.arm ? ` · ${arm.arm} arm` : apartOf(arm).length > 0 && ` · every arm but ${apartOf(arm).join(', ')}`}
            {arm.role !== 'leader' &&
              arm.tcp_max_mps !== null &&
              arm.tcp_max_mps !== undefined &&
              ` · tool ≤ ${gainText(arm.tcp_max_mps)} m/s`}
          </caption>
          <thead>
            <tr className="text-muted">
              <th className="py-0.5 text-left font-normal">joint</th>
              <th className="py-0.5 text-right font-normal">kp</th>
              <th className="py-0.5 text-right font-normal">kd</th>
              <th className="py-0.5 text-right font-normal">max °/s</th>
            </tr>
          </thead>
          <tbody>
            {arm.joints.map((joint, index) => (
              <tr key={index} className="border-t border-line">
                <td className="py-0.5">J{index + 1}</td>
                <td className="py-0.5 text-right">{gainText(joint.kp)}</td>
                <td className="py-0.5 text-right">{gainText(joint.kd)}</td>
                <td className="py-0.5 text-right">
                  {joint.max_dps === null || joint.max_dps === undefined ? '—' : gainText(joint.max_dps)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </div>
  )
}

/** Every setting a gripper preset holds, each with its unit, and those of each arm it holds apart. */
function GripperDetail({ preset }: { preset: GripperPreset }) {
  const apart = Object.keys(preset.arms)
  const groups = [
    { caption: apart.length > 0 ? `every arm but ${apart.join(', ')}` : null, settings: preset },
    ...Object.entries(preset.arms).map(([arm, settings]) => ({ caption: `${arm} arm`, settings })),
  ]
  return (
    <div className="flex flex-col gap-3 pt-1">
      {groups.map(({ caption, settings }) => {
        const values: Record<string, number | undefined> = { kp: settings.kp, kd: settings.kd, ...settings.assist }
        return (
          <div key={caption ?? ''} className="flex flex-col gap-1">
            {caption && <span className="text-[11px] font-semibold text-muted">{caption}</span>}
            <dl className="grid max-w-md grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 text-xs">
              {GRIPPER_FIELDS.map(({ key, label, unit }) =>
                values[key] === undefined ? null : (
                  <div key={key} className="contents">
                    <dt className="text-muted">{label}</dt>
                    <dd className="font-mono">
                      {gainText(values[key])} {unit}
                    </dd>
                  </div>
                )
              )}
            </dl>
          </div>
        )
      })}
    </div>
  )
}

/** A name, renamed in place from its pencil: Enter takes the new one, Escape or an empty one leaves it. */
function Name({ name, disabled, onRename }: { name: string; disabled: boolean; onRename: (name: string) => void }) {
  const [typed, setTyped] = useState<string | null>(null)
  if (typed === null) {
    return (
      <span className="flex items-center gap-1">
        <span className="font-semibold">{name}</span>
        <button
          type="button"
          aria-label={`Rename ${name}`}
          title="Rename"
          disabled={disabled}
          className="flex size-7 cursor-pointer items-center justify-center rounded-sm text-muted hover:bg-surface hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
          onClick={() => setTyped(name)}
        >
          <Pencil className="size-3.5" />
        </button>
      </span>
    )
  }
  const commit = () => {
    const next = typed.trim()
    setTyped(null)
    if (next !== '' && next !== name) onRename(next)
  }
  return (
    <input
      autoFocus
      aria-label={`New name for ${name}`}
      value={typed}
      maxLength={NAME_MAX}
      onChange={(event) => setTyped(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') commit()
        if (event.key === 'Escape') setTyped(null)
      }}
      className="h-9 w-40 rounded-sm border border-line-strong bg-card px-2 text-sm font-semibold outline-none focus-visible:border-ink"
    />
  )
}

/** Delete in two taps: the first asks, on the row itself, the second does it. */
function DeleteButton({
  what,
  disabled,
  title,
  onDelete,
}: {
  what: string
  disabled: boolean
  title?: string
  onDelete: () => void
}) {
  const [asking, setAsking] = useState(false)
  if (!asking) {
    return (
      <Button
        size="sm"
        variant="ghost"
        className="text-bad-ink"
        aria-label={`Delete ${what}`}
        title={title ?? 'Delete'}
        disabled={disabled}
        onClick={() => setAsking(true)}
      >
        <Trash2 className="size-4" />
      </Button>
    )
  }
  return (
    <span className="flex items-center gap-1.5 text-[13px]">
      Delete {what}?
      <Button size="sm" variant="danger" disabled={disabled} onClick={onDelete}>
        Delete
      </Button>
      <Button size="sm" variant="quiet" onClick={() => setAsking(false)}>
        Keep
      </Button>
    </span>
  )
}

/**
 * The dialog that makes a profile: its name, and the arm preset and gripper preset it pairs, each picked from those
 * saved, with their numbers, or saved from what runs on the spot.
 */
function NewProfile({
  controller,
  armPresets,
  gripperPresets,
  active,
  runningWhy,
  onSaveArmPreset,
  onSaveGripperPreset,
  onMade,
}: {
  controller: string
  armPresets: ArmPreset[]
  gripperPresets: GripperPreset[]
  active: TuningProfile | undefined
  runningWhy: string | null
  onSaveArmPreset: (name: string) => Promise<unknown>
  onSaveGripperPreset: (name: string) => Promise<unknown>
  onMade: () => void
}) {
  const fittingArms = armPresets.filter((preset) => preset.unfit === null)
  const fittingGrippers = gripperPresets.filter((preset) => preset.fits)
  const [name, setName] = useState('')
  const [arm, setArm] = useState<number | null>(active?.arm_preset ?? fittingArms[0]?.id ?? null)
  const [gripper, setGripper] = useState<number | null>(active?.gripper_preset ?? fittingGrippers[0]?.id ?? null)
  // A preset saved from inside the dialog is picked as it appears.
  const [armCount, setArmCount] = useState(fittingArms.length)
  if (armCount !== fittingArms.length) {
    setArmCount(fittingArms.length)
    setArm(fittingArms.at(-1)?.id ?? null)
  }
  const [gripperCount, setGripperCount] = useState(fittingGrippers.length)
  if (gripperCount !== fittingGrippers.length) {
    setGripperCount(fittingGrippers.length)
    setGripper(fittingGrippers.at(-1)?.id ?? null)
  }
  const action = useAction()
  const make = async () => {
    if (arm === null) return
    const body = { name, controller, arm_preset: arm, gripper_preset: gripper }
    const made = await action.run('make', () => call(client.POST('/api/v1/tuning/profiles', { body })))
    if (made) onMade()
  }

  return (
    <DialogContent
      title="New profile"
      description={`An arm preset and a gripper preset for the ${controllerLabel(controller).toLowerCase()} controller, under one name to switch to.`}
      className="max-w-[min(860px,calc(100vw-32px))]"
    >
      <label className="flex flex-col gap-1.5 text-sm font-semibold">
        Name
        <input
          autoFocus
          value={name}
          placeholder="e.g. stiff-arm-firm-grip"
          maxLength={NAME_MAX}
          onChange={(event) => setName(event.target.value)}
          className="h-11 rounded-sm border border-line-strong bg-card px-3 text-sm font-normal outline-none focus-visible:border-ink"
        />
      </label>
      <div className="grid gap-4 md:grid-cols-2">
        <Picker
          title="Arm preset"
          options={fittingArms.map((preset) => ({ id: preset.id, name: preset.name, line: armPresetLine(preset) }))}
          picked={arm}
          onPick={setArm}
          empty="No arm preset fits this robot yet."
          save={
            <SaveRunning
              label="Save running"
              placeholder="New preset, e.g. stiff"
              why={runningWhy}
              busy={false}
              onSave={onSaveArmPreset}
            />
          }
        />
        <Picker
          title="Gripper preset"
          options={[
            ...fittingGrippers.map((preset) => ({
              id: preset.id,
              name: preset.name,
              line: gripperPresetLine(preset),
            })),
            { id: null, name: 'None', line: 'The grippers keep what they run' },
          ]}
          picked={gripper}
          onPick={setGripper}
          save={
            <SaveRunning
              label="Save running"
              placeholder="New preset, e.g. firm"
              why={runningWhy}
              busy={false}
              onSave={onSaveGripperPreset}
            />
          }
        />
      </div>
      <ErrorNote error={action.error} />
      <div className="flex justify-end gap-2">
        <DialogClose asChild>
          <Button variant="quiet">Cancel</Button>
        </DialogClose>
        <Button
          variant="dark"
          disabled={name.trim() === '' || arm === null || action.pending !== null}
          onClick={() => void make()}
        >
          {action.pending === null ? <Plus className="size-4" /> : <Spinner className="size-4" />}
          Make profile
        </Button>
      </div>
    </DialogContent>
  )
}

/** One half of a new profile: the presets to pick from, each with its numbers, and the line that saves another. */
function Picker({
  title,
  options,
  picked,
  onPick,
  empty,
  save,
}: {
  title: string
  options: { id: number | null; name: string; line: string }[]
  picked: number | null
  onPick: (id: number | null) => void
  empty?: string
  save: ReactNode
}) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="mb-1 text-sm font-semibold">{title}</legend>
      {options.length === 0 && empty && <p className="text-sm text-muted">{empty}</p>}
      <div role="radiogroup" aria-label={title} className="flex max-h-64 flex-col gap-1.5 overflow-y-auto">
        {options.map((option) => (
          <button
            key={option.id ?? 'none'}
            type="button"
            role="radio"
            aria-checked={option.id === picked}
            onClick={() => onPick(option.id)}
            className={cn(
              'flex cursor-pointer flex-col items-start gap-0.5 rounded-md border px-3 py-2 text-left',
              option.id === picked ? 'border-ink bg-surface' : 'border-line hover:bg-surface'
            )}
          >
            <span className="flex w-full items-center gap-2 text-sm font-semibold">
              <span className="flex-1 truncate">{option.name}</span>
              {option.id === picked && <Check className="size-4" />}
            </span>
            <span className="font-mono text-xs text-ink-2">{option.line}</span>
          </button>
        ))}
      </div>
      {save}
    </fieldset>
  )
}
