import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { Check, ChevronDown, Plus } from 'lucide-react'
import { useState, type ReactNode } from 'react'

import { CONTROLLER_USES, controllerLabel, type TuningProfile } from '@/api/tuning'
import { Button } from '@/components/ui/Button'
import { DialogClose, DialogContent } from '@/components/ui/Dialog'
import { InfoTip } from '@/components/ui/InfoTip'
import { Spinner } from '@/components/ui/Spinner'
import { cn } from '@/lib/utils'

import { NAME_MAX } from './ManagePresets'

const menuClass = 'z-50 flex min-w-56 flex-col rounded-md border border-line bg-card p-1 shadow-xl'
const itemClass =
  'flex cursor-pointer items-center gap-2 rounded-sm px-3 py-2 text-sm outline-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40 data-[highlighted]:bg-surface'

/** Which controller's tuning the page shows: a quiet line, where the profiles are the page's subject. */
export function ControllerPicker({
  controllers,
  controller,
  driving,
  blocked,
  onPick,
}: {
  controllers: string[]
  controller: string | null
  /** The controller driving the arms now, while the robot is up. */
  driving: string | null
  /** Why another cannot be picked right now, `null` when it can. */
  blocked: string | null
  onPick: (controller: string) => void
}) {
  return (
    <span className="flex items-center gap-1.5 text-sm text-muted">
      Tuning for
      <DropdownMenu.Root>
        <DropdownMenu.Trigger
          aria-label={`Tuning for ${controller === null ? 'no controller' : controllerLabel(controller)}. Change`}
          className="flex h-9 cursor-pointer items-center gap-1.5 rounded-sm border border-line-strong bg-card px-2.5 font-semibold text-ink hover:bg-surface"
        >
          {controller === null ? '—' : controllerLabel(controller)}
          <ChevronDown className="size-4 text-muted" />
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content align="end" sideOffset={6} className={cn(menuClass, 'w-64')}>
            <DropdownMenu.RadioGroup value={controller ?? ''} onValueChange={onPick}>
              {controllers.map((name) => (
                <DropdownMenu.RadioItem
                  key={name}
                  value={name}
                  disabled={blocked !== null && name !== controller}
                  title={blocked !== null && name !== controller ? blocked : CONTROLLER_USES[name]}
                  className={itemClass}
                >
                  <Check className={cn('size-4 shrink-0', name !== controller && 'invisible')} />
                  <span className="flex-1 font-semibold text-ink">{controllerLabel(name)}</span>
                  {name === driving && <span className="text-[13px] text-muted">driving now</span>}
                </DropdownMenu.RadioItem>
              ))}
            </DropdownMenu.RadioGroup>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      {controller !== null && CONTROLLER_USES[controller] && (
        <InfoTip label="">
          <span className="font-semibold text-ink">{controllerLabel(controller)} controller.</span>{' '}
          {CONTROLLER_USES[controller]} Each controller has its own gains and its own profiles.
        </InfoTip>
      )}
    </span>
  )
}

/**
 * Every profile of the controller, the shipped ones and the operator's alike, one tile each, and the tile that makes
 * another. A tile says where its profile stands; picking one stages it, which changes nothing on the robot.
 */
export function ProfileTiles({
  profiles,
  shown,
  standing,
  disabled,
  onPick,
  onNew,
}: {
  profiles: TuningProfile[]
  /** The profile the page shows, by number. */
  shown: number | null
  /** Where a profile stands, in a word or two, and whether the robot is on it; `null` for one that just waits. */
  standing: (profile: TuningProfile) => { text: string; on: boolean } | null
  disabled: boolean
  onPick: (profile: TuningProfile) => void
  onNew: () => void
}) {
  return (
    <div role="radiogroup" aria-label="Profile" className="flex flex-wrap gap-2">
      {profiles.map((profile) => {
        const stands = standing(profile)
        return (
          <button
            key={profile.id}
            type="button"
            role="radio"
            aria-checked={profile.id === shown}
            disabled={disabled}
            title={profile.unfit ?? undefined}
            onClick={() => onPick(profile)}
            className={cn(
              'flex h-14 min-w-28 cursor-pointer flex-col items-center justify-center rounded-md border-2 px-3.5 disabled:cursor-not-allowed',
              profile.id === shown ? 'border-ink bg-card' : 'border-transparent bg-surface hover:bg-surface-2',
              profile.unfit !== null && 'opacity-50'
            )}
          >
            <span className="max-w-44 truncate text-[15px] font-semibold">{profile.name}</span>
            {(stands !== null || profile.unfit !== null) && (
              <span
                className={cn(
                  'flex items-center gap-1.5 text-xs',
                  stands?.on ? 'font-semibold text-ink' : 'text-muted'
                )}
              >
                {stands?.on && <span className="size-2 rounded-full bg-accent" />}
                {stands?.text ?? 'Not for this robot'}
              </span>
            )}
          </button>
        )
      })}
      <button
        type="button"
        disabled={disabled}
        onClick={onNew}
        title="Save the numbers below as a new profile"
        className="flex h-14 cursor-pointer items-center gap-1.5 rounded-md border-2 border-dashed border-line-strong px-3.5 text-sm font-semibold text-ink-2 hover:bg-surface disabled:cursor-not-allowed disabled:opacity-40"
      >
        <Plus className="size-4" />
        New profile
      </button>
    </div>
  )
}

/** One half of a profile: the preset it is on, picked from those that fit, and what that preset is in a line. */
export function Slot({
  label,
  name,
  value,
  options,
  unheld,
  line,
  disabled,
  onPick,
}: {
  label: string
  /** What the picker is called, for whoever cannot see it. */
  name: string
  /** The preset the numbers below are, by number; `null` where they are no preset's. */
  value: number | null
  options: { id: number; name: string }[]
  /** What the picker says while the numbers are no preset's. */
  unheld: string
  line: string
  disabled: boolean
  onPick: (id: number) => void
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 rounded-md bg-surface px-3 py-2">
      <div className="flex items-center gap-2">
        <span className="w-16 shrink-0 text-[11px] font-semibold tracking-[0.06em] text-muted uppercase">{label}</span>
        <select
          aria-label={name}
          className="h-9 min-w-0 flex-1 cursor-pointer truncate rounded-sm border border-line-strong bg-card px-2 text-sm font-semibold outline-none focus-visible:border-ink disabled:cursor-not-allowed disabled:opacity-40"
          value={value ?? ''}
          disabled={disabled}
          onChange={(event) => onPick(Number(event.target.value))}
        >
          {value === null && (
            <option value="" disabled>
              {unheld}
            </option>
          )}
          {options.map((option) => (
            <option key={option.id} value={option.id}>
              {option.name}
            </option>
          ))}
        </select>
      </div>
      <span className="text-xs text-ink-2">{line}</span>
    </div>
  )
}

/** One thing a menu does; `why` says what stops it, and then it cannot be picked. */
export interface MenuAction {
  label: string
  about?: string
  why?: string | null
  danger?: boolean
  onPick: () => void
}

/** A button that opens a short list of things to do. */
export function Menu({
  label,
  trigger,
  actions,
  align = 'end',
}: {
  label: string
  trigger: ReactNode
  actions: MenuAction[]
  align?: 'start' | 'end'
}) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild aria-label={label}>
        {trigger}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align={align} sideOffset={6} className={cn(menuClass, 'max-w-80')}>
          {actions.map((action) => (
            <DropdownMenu.Item
              key={action.label}
              disabled={action.why !== null && action.why !== undefined}
              title={action.why ?? undefined}
              onSelect={action.onPick}
              className={cn(itemClass, 'flex-col items-start gap-0', action.danger && 'text-bad-ink')}
            >
              <span className="font-medium">{action.label}</span>
              {(action.why ?? action.about) && (
                <span className="text-[13px] text-muted">{action.why ?? action.about}</span>
              )}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}

/** Asks the name a new profile is saved under: one name, and the numbers below are it. */
export function SaveAsDialog({
  taken,
  suggested,
  about,
  pending,
  error,
  onSave,
}: {
  taken: string[]
  suggested: string
  about: string
  pending: boolean
  error: ReactNode
  onSave: (name: string) => void
}) {
  const [name, setName] = useState(suggested)
  const trimmed = name.trim()
  const clash = taken.includes(trimmed)
  return (
    <DialogContent title="Save as a new profile" description={about} className="max-w-130">
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          if (trimmed !== '' && !clash) onSave(trimmed)
        }}
      >
        <label className="flex flex-col gap-1.5 text-sm font-semibold">
          Name
          <input
            autoFocus
            value={name}
            maxLength={NAME_MAX}
            placeholder="e.g. Fragile parts"
            onChange={(event) => setName(event.target.value)}
            className="h-11 rounded-sm border border-line-strong bg-card px-3 text-sm font-normal outline-none focus-visible:border-ink"
          />
          {clash && <span className="font-normal text-bad-ink">{trimmed} is taken: pick another name.</span>}
        </label>
        {error}
        <div className="flex justify-end gap-2">
          <DialogClose asChild>
            <Button variant="quiet">Cancel</Button>
          </DialogClose>
          <Button type="submit" variant="dark" disabled={trimmed === '' || clash || pending}>
            {pending && <Spinner className="size-4" />}
            Save profile
          </Button>
        </div>
      </form>
    </DialogContent>
  )
}

/** A preset a save would change that other profiles are made of too, and those profiles' names. */
export interface SharedPreset {
  kind: 'arm' | 'gripper'
  name: string
  others: string[]
}

/**
 * Asks, before a profile is saved over presets other profiles use, whether they change with it or the profile takes
 * presets of its own.
 */
export function SharedDialog({
  profile,
  shared,
  pending,
  error,
  onSave,
}: {
  profile: string
  shared: SharedPreset[]
  pending: boolean
  error: ReactNode
  onSave: (how: 'all' | 'new') => void
}) {
  const [how, setHow] = useState<'all' | 'new'>('all')
  const others = [...new Set(shared.flatMap((preset) => preset.others))]
  const presets = shared.map((preset) => `${preset.kind} preset, ${preset.name},`).join(' and its ')
  return (
    <DialogContent
      title={`Save to ${profile}`}
      description={`${profile}’s ${presets} ${shared.length > 1 ? 'are' : 'is'} also used by the profile${others.length > 1 ? 's' : ''} ${others.join(', ')}.`}
      className="max-w-130"
    >
      <div role="radiogroup" aria-label="What the save changes" className="flex flex-col gap-2">
        {(
          [
            ['all', `Change ${others.join(', ')} too`, 'The preset is updated, for every profile made of it.'],
            ['new', `Only ${profile}`, `${profile} takes a new preset of its own, and the others stay as they are.`],
          ] as const
        ).map(([id, title, help]) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={how === id}
            onClick={() => setHow(id)}
            className={cn(
              'flex cursor-pointer flex-col items-start gap-0.5 rounded-md border px-3 py-2.5 text-left',
              how === id ? 'border-ink bg-surface' : 'border-line hover:bg-surface'
            )}
          >
            <span className="text-[15px] font-semibold">{title}</span>
            <span className="text-[13px] text-muted">{help}</span>
          </button>
        ))}
      </div>
      {error}
      <div className="flex justify-end gap-2">
        <DialogClose asChild>
          <Button variant="quiet">Cancel</Button>
        </DialogClose>
        <Button variant="dark" disabled={pending} onClick={() => onSave(how)}>
          {pending && <Spinner className="size-4" />}
          Save
        </Button>
      </div>
    </DialogContent>
  )
}

/** Asks before a profile is deleted, or the shipped ones are put back: neither is undone. */
export function ConfirmDialog({
  title,
  about,
  confirm,
  danger = false,
  pending,
  error,
  onConfirm,
}: {
  title: string
  about: string
  confirm: string
  danger?: boolean
  pending: boolean
  error: ReactNode
  onConfirm: () => void
}) {
  return (
    <DialogContent title={title} description={about} className="max-w-130">
      {error}
      <div className="flex justify-end gap-2">
        <DialogClose asChild>
          <Button variant="quiet">Cancel</Button>
        </DialogClose>
        <Button variant={danger ? 'danger' : 'dark'} disabled={pending} onClick={onConfirm}>
          {pending && <Spinner className="size-4" />}
          {confirm}
        </Button>
      </div>
    </DialogContent>
  )
}
